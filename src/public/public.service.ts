import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BookingVerification } from '../../generated/prisma/client';
import { EmployeesService } from '../employees/employees.service';
import { CustomersService } from '../customers/customers.service';
import { AppointmentsService } from '../appointments/appointments.service';
import { BookingVerificationService } from '../booking-verification/booking-verification.service';
import { NotificationsService } from '../notifications/notifications.service';
import { envs } from '../common/configs/envs';
import { hasPrismaErrorCode } from '../common/prisma/prisma-error.util';
import { CreatePublicAppointmentDto } from './dto/create-public-appointment.dto';
import { VerifyPublicAppointmentDto } from './dto/verify-public-appointment.dto';
import { isDisposableEmail } from './helpers/disposable-domains';
import { TurnstileService } from './turnstile.service';

const BOOKING_REQUEST_MESSAGE = 'Revisá tu email para confirmar tu turno.';
const MAIL_FAILURE_MESSAGE =
  'No se pudo enviar el email de verificación. Intentá nuevamente más tarde.';

@Injectable()
export class PublicService {
  private readonly logger = new Logger(PublicService.name);

  constructor(
    private readonly employeesService: EmployeesService,
    private readonly customersService: CustomersService,
    private readonly appointmentsService: AppointmentsService,
    private readonly bookingVerificationService: BookingVerificationService,
    private readonly notificationsService: NotificationsService,
    private readonly turnstileService: TurnstileService,
  ) {}

  // Profesionales disponibles para reservar (id + nombre)
  listEmployees() {
    return this.employeesService.findPublicEmployees();
  }

  /**
   * Solicita una reserva pública: crea solo una BookingVerification y envía el
   * email con el enlace. No crea Customer ni Appointment hasta verificar.
   * La respuesta es idéntica exista o no un cliente con ese email/teléfono.
   */
  async createBooking(dto: CreatePublicAppointmentDto, clientIp?: string) {
    const fakeExpiresAt = new Date(
      Date.now() + envs.bookingVerificationTtlMinutes * 60_000,
    ).toISOString();

    // Honeypot: respuesta idéntica sin efectos secundarios.
    if (dto.website && dto.website.trim().length > 0) {
      return { message: BOOKING_REQUEST_MESSAGE, expiresAt: fakeExpiresAt };
    }

    await this.turnstileService.assertValid(dto.captchaToken, clientIp);

    const email = dto.email.trim().toLowerCase();
    if (isDisposableEmail(email)) {
      throw new BadRequestException('Usá un email válido que no sea temporal.');
    }

    const phone = dto.phone.trim();
    await this.bookingVerificationService.assertContactCanRequest({
      email,
      phone,
    });

    const employee = await this.employeesService.findOneEmployee(
      dto.employeeId,
    );
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const { startsAt, endsAt } =
      await this.appointmentsService.assertSlotBookable({
        employee,
        startsAt: dto.startsAt,
        durationMinutes: employee.slotMinutes,
      });

    const { verification, token } =
      await this.bookingVerificationService.createPending({
        name: dto.name,
        phone,
        email,
        notes: dto.notes,
        employeeId: employee.id,
        startsAt,
        endsAt,
      });

    try {
      await this.notificationsService.sendBookingVerification({
        to: email,
        customerName: dto.name,
        employeeName: employee.name,
        startsAt,
        token,
        expiresInMinutes: envs.bookingVerificationTtlMinutes,
      });
    } catch (error) {
      // Nunca logueamos el token ni el email completo.
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.error(
        `Error sending booking verification email for verification ${verification.id} (${errorName})`,
      );
      try {
        await this.bookingVerificationService.deleteById(verification.id);
      } catch {
        this.logger.error(
          `Could not rollback booking verification ${verification.id}`,
        );
      }
      throw new ServiceUnavailableException(MAIL_FAILURE_MESSAGE);
    }

    return {
      message: BOOKING_REQUEST_MESSAGE,
      expiresAt: verification.expiresAt.toISOString(),
    };
  }

  /**
   * Consume el token de verificación y recién ahí crea/reutiliza el Customer y
   * crea el Appointment. Si el turno ya no está disponible (409), el token queda
   * consumido igualmente para evitar replays; el cliente debe pedir otro enlace.
   */
  async verifyBooking(dto: VerifyPublicAppointmentDto) {
    const verification = await this.bookingVerificationService.consumeToken(
      dto.token,
    );

    const customer = await this.resolveCustomerForVerification(verification);

    const created = await this.appointmentsService.createAppointment({
      customerId: customer.id,
      employeeId: verification.employeeId,
      startsAt: verification.startsAt.toISOString(),
      notes: verification.notes ?? undefined,
    });

    return {
      id: created.id,
      startsAt: created.startsAt,
      endsAt: created.endsAt,
      employeeName: created.employee.name,
      status: created.status,
    };
  }

  private async resolveCustomerForVerification(
    verification: BookingVerification,
  ) {
    let customer = await this.customersService.findByPhone(verification.phone);
    if (!customer) {
      customer = await this.customersService.findByEmail(verification.email);
    }
    if (customer) {
      return customer;
    }

    try {
      return await this.customersService.createCustomer({
        name: verification.name,
        phone: verification.phone,
        email: verification.email,
      });
    } catch (error) {
      // Otro request pudo crear el cliente en paralelo.
      if (hasPrismaErrorCode(error, 'P2002')) {
        const existing =
          (await this.customersService.findByPhone(verification.phone)) ??
          (await this.customersService.findByEmail(verification.email));
        if (existing) {
          return existing;
        }
      }
      throw error;
    }
  }

  // Próximos turnos del cliente (por teléfono), con si es cancelable o no.
  async listUpcoming(phone: string) {
    const normalized = phone.trim();
    const appointments =
      await this.appointmentsService.findUpcomingByPhone(normalized);
    const cutoff = Date.now() + envs.cancellationCutoffHours * 3_600_000;

    return {
      items: appointments.map((a) => ({
        id: a.id,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
        employeeName: a.employee.name,
        cancellable: a.startsAt.getTime() > cutoff,
      })),
    };
  }

  // Cancela un turno verificando que el teléfono coincida y respetando el cutoff.
  async cancel(id: string, phone: string) {
    const normalized = phone.trim();
    const appointment = await this.appointmentsService.findByIdAndPhone(
      id,
      normalized,
    );

    // 404 genérico para no filtrar si el turno existe o no
    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }
    if (
      appointment.status !== 'PENDING' &&
      appointment.status !== 'CONFIRMED'
    ) {
      throw new BadRequestException('Appointment cannot be cancelled');
    }

    const cutoff = Date.now() + envs.cancellationCutoffHours * 3_600_000;
    if (appointment.startsAt.getTime() <= cutoff) {
      throw new BadRequestException(
        `Appointment can only be cancelled at least ${envs.cancellationCutoffHours} hours in advance`,
      );
    }

    await this.appointmentsService.cancelAppointment(id);
    return { id, status: 'CANCELLED' };
  }
}
