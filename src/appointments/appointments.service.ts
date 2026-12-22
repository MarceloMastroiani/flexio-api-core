import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import {
  AppointmentsRepository,
  AppointmentWithRelations,
} from './appointments.repository';
import { EmployeesService } from '../employees/employees.service';
import { CustomersService } from '../customers/customers.service';
import { ServicesService } from '../services/services.service';
import { Employee, Prisma } from '../../generated/prisma/client';
import { AppointmentStatus } from '../../generated/prisma/enums';
import { GetAvailableSlotsDto } from './dto/get-available-slots.dto';
import { FindAppointmentsQueryDto } from './dto/find-appointments-query.dto';
import {
  calculateAvailableSlots,
  isWithinWorkingHours,
  type WorkingHours,
} from './helpers/availability.helper';
import { resolveRange } from '../reports/helpers/date-range.helper';
import { envs } from '../common/configs/envs';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { MAX_EXTRA_SLOTS } from './appointments.constants';
import { isOverlapError } from './helpers/prisma-error.helper';
import { DateTime } from 'luxon';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingVerificationService } from '../booking-verification/booking-verification.service';

export { MAX_EXTRA_SLOTS };

const ALLOWED_STATUS_TRANSITIONS: Record<
  AppointmentStatus,
  AppointmentStatus[]
> = {
  PENDING: ['CONFIRMED', 'COMPLETED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly employeesService: EmployeesService,
    private readonly customersService: CustomersService,
    private readonly servicesService: ServicesService,
    private readonly notificationsService: NotificationsService,
    private readonly bookingVerificationService: BookingVerificationService,
  ) {}

  /**
   * Si el usuario es STAFF, devuelve el id de su empleado para restringir
   * todas las consultas a su propia agenda. ADMIN no tiene restricción.
   */
  private async resolveEmployeeScope(
    user?: AuthenticatedUser,
  ): Promise<string | null> {
    if (!user || user.role !== 'STAFF') {
      return null;
    }

    const employee = await this.employeesService.findEmployeeByUserId(
      user.userId,
    );
    if (!employee) {
      throw new ForbiddenException(
        'Tu usuario no está vinculado a un empleado',
      );
    }

    return employee.id;
  }

  // Obtiene los horarios disponibles de un empleado en una fecha.
  // La duración de cada slot es el `slotMinutes` configurado para el empleado.
  async getAvailableSlots(dto: GetAvailableSlotsDto) {
    const { employeeId, date } = dto;

    const employee =
      await this.appointmentsRepository.getEmployeeWithAvailability(employeeId);
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    // Rango del día local del negocio (00:00 local → 00:00 local del día siguiente)
    const range = resolveRange({ from: date, to: date });

    const [busyAppointments, pendingVerifications] = await Promise.all([
      this.appointmentsRepository.getBusyAppointments(
        employeeId,
        range.fromUtc,
        range.toUtcExclusive,
      ),
      this.bookingVerificationService.findActiveBusyRanges(
        employeeId,
        range.fromUtc,
        range.toUtcExclusive,
      ),
    ]);

    const busyRanges = [
      ...busyAppointments.map((a) => ({
        start: a.startsAt,
        end: a.endsAt,
      })),
      ...pendingVerifications.map((v) => ({
        start: v.startsAt,
        end: v.endsAt,
      })),
    ];

    return calculateAvailableSlots(
      date,
      employee.availability as Record<string, { start: string; end: string }[]>,
      employee.slotMinutes,
      busyRanges,
      envs.businessTimezone,
    );
  }

  /**
   * Valida que un empleado pueda recibir un turno en el horario indicado:
   * duración permitida, futuro, horario laboral, sin solapar turnos activos
   * ni verificaciones públicas pendientes vigentes.
   */
  async assertSlotBookable(params: {
    employee: Pick<Employee, 'id' | 'slotMinutes' | 'availability'>;
    startsAt: string | Date;
    durationMinutes?: number | undefined;
  }): Promise<{ startsAt: Date; endsAt: Date }> {
    const { employee, durationMinutes } = params;
    const slotMinutes = employee.slotMinutes;
    const effectiveDuration = durationMinutes ?? slotMinutes;
    const slots = effectiveDuration / slotMinutes;

    if (
      !Number.isInteger(effectiveDuration) ||
      !Number.isInteger(slots) ||
      slots < 1 ||
      slots > 1 + MAX_EXTRA_SLOTS
    ) {
      throw new BadRequestException(
        `Duration must be a multiple of ${slotMinutes} minutes, between 1 and ${1 + MAX_EXTRA_SLOTS} slots`,
      );
    }

    const startsAt =
      params.startsAt instanceof Date
        ? params.startsAt
        : new Date(params.startsAt);
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('Invalid startsAt');
    }
    if (startsAt.getTime() < Date.now()) {
      throw new BadRequestException('Appointment cannot be in the past');
    }

    const endsAt = new Date(startsAt.getTime() + effectiveDuration * 60_000);

    if (
      !isWithinWorkingHours(
        employee.availability as WorkingHours,
        startsAt,
        endsAt,
        envs.businessTimezone,
      )
    ) {
      throw new BadRequestException(
        'Appointment is outside employee working hours',
      );
    }

    const [isAvailable, hasPendingOverlap] = await Promise.all([
      this.appointmentsRepository.checkAvailability(
        employee.id,
        startsAt,
        endsAt,
      ),
      this.bookingVerificationService.hasActiveOverlap(
        employee.id,
        startsAt,
        endsAt,
      ),
    ]);

    if (!isAvailable || hasPendingOverlap) {
      throw new ConflictException(
        'That time slot is already occupied for this employee',
      );
    }

    return { startsAt, endsAt };
  }

  // Crea un nuevo turno (sin servicio; el servicio se asigna después)
  async createAppointment(
    createAppointmentDto: CreateAppointmentDto,
  ): Promise<AppointmentWithRelations> {
    const employee = await this.employeesService.findOneEmployee(
      createAppointmentDto.employeeId,
    );
    if (!employee) {
      throw new NotFoundException('Employee not found');
    }

    const customer = await this.customersService.findOneCustomer(
      createAppointmentDto.customerId,
    );
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const { startsAt, endsAt } = await this.assertSlotBookable({
      employee,
      startsAt: createAppointmentDto.startsAt,
      durationMinutes: createAppointmentDto.durationMinutes,
    });

    try {
      const created = await this.appointmentsRepository.createAppointment({
        employeeId: createAppointmentDto.employeeId,
        customerId: createAppointmentDto.customerId,
        startsAt,
        endsAt,
        notes: createAppointmentDto.notes ?? undefined,
      });
      this.notifyConfirmation(created);
      return created;
    } catch (error) {
      if (isOverlapError(error)) {
        throw new ConflictException(
          'That time slot is already occupied for this employee',
        );
      }
      throw error;
    }
  }

  // Envía la confirmación sin bloquear ni romper la reserva si falla.
  private notifyConfirmation(appointment: AppointmentWithRelations): void {
    if (!appointment.customer?.email) {
      return;
    }
    const onError = (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Error sending confirmation for appointment ${appointment.id}: ${message}`,
      );
    };
    try {
      void Promise.resolve(
        this.notificationsService.sendConfirmation(appointment.id),
      ).catch(onError);
    } catch (error) {
      onError(error);
    }
  }

  // Obtiene todos los turnos
  findAllAppointments() {
    return this.appointmentsRepository.findAllAppointments();
  }

  // Lista paginada con filtros (fecha local, estado, empleado, servicio, texto)
  async findPaged(dto: FindAppointmentsQueryDto, user?: AuthenticatedUser) {
    const page = dto.page ?? 1;
    const pageSize = dto.pageSize ?? 20;
    const order = dto.order ?? 'asc';
    const scopeEmployeeId = await this.resolveEmployeeScope(user);

    const where: Prisma.AppointmentWhereInput = {};

    if (dto.from || dto.to) {
      const from = dto.from ?? dto.to!;
      const to = dto.to ?? dto.from!;
      const range = resolveRange({ from, to });
      where.startsAt = { gte: range.fromUtc, lt: range.toUtcExclusive };
    }

    if (dto.status) {
      where.status = dto.status;
    }
    if (scopeEmployeeId) {
      // STAFF: se fuerza su propio empleado, ignorando el filtro de la query.
      where.employeeId = scopeEmployeeId;
    } else if (dto.employeeId) {
      where.employeeId = dto.employeeId;
    }
    if (dto.serviceId) {
      where.serviceId = dto.serviceId;
    }
    if (dto.withoutService) {
      where.serviceId = null;
    }

    const q = dto.q?.trim();
    if (q) {
      where.OR = [
        { customer: { name: { contains: q, mode: 'insensitive' } } },
        { customer: { phone: { contains: q } } },
      ];
    }

    const { items, total } = await this.appointmentsRepository.findPaged({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      order,
    });

    return { items, total, page, pageSize };
  }

  // Obtiene todos los turnos de hoy en la zona horaria del negocio
  // (STAFF: solo los de su empleado)
  async findToday(user?: AuthenticatedUser) {
    const scopeEmployeeId = await this.resolveEmployeeScope(user);
    const today = DateTime.now().setZone(envs.businessTimezone).toISODate()!;
    const range = resolveRange({ from: today, to: today });
    return this.appointmentsRepository.findToday(
      range.fromUtc,
      range.toUtcExclusive,
      scopeEmployeeId ?? undefined,
    );
  }

  // Actualiza un turno: estado, servicio asignado, duración (extender) y notas
  async updateAppointment(
    id: string,
    dto: UpdateAppointmentDto,
    user?: AuthenticatedUser,
  ) {
    const existing = await this.appointmentsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Appointment not found');
    }

    const scopeEmployeeId = await this.resolveEmployeeScope(user);
    if (scopeEmployeeId && existing.employeeId !== scopeEmployeeId) {
      throw new ForbiddenException(
        'No podés modificar turnos de otro empleado',
      );
    }

    if (dto.status !== undefined && dto.status !== existing.status) {
      const allowed: AppointmentStatus[] =
        ALLOWED_STATUS_TRANSITIONS[existing.status] ?? [];
      if (!allowed.includes(dto.status)) {
        throw new ConflictException(
          `Invalid status transition from ${existing.status} to ${dto.status}`,
        );
      }
    }

    if (
      dto.serviceId !== undefined &&
      (existing.status === 'CANCELLED' || dto.status === 'CANCELLED')
    ) {
      throw new BadRequestException(
        'Cannot assign a service to a cancelled appointment',
      );
    }

    // Si se asigna un servicio, validar que exista, esté activo y capturar su precio actual
    const assignedService = dto.serviceId
      ? await this.servicesService.findOneService(dto.serviceId)
      : null;

    if (assignedService && !assignedService.active) {
      throw new BadRequestException('Cannot assign an inactive service');
    }

    const data: Prisma.AppointmentUpdateInput = {};

    if (dto.status !== undefined) {
      data.status = dto.status;
    }
    if (dto.serviceId !== undefined) {
      // Asigna o desasigna el servicio mediante la relación
      data.service = dto.serviceId
        ? { connect: { id: dto.serviceId } }
        : { disconnect: true };
      // Snapshot del precio del servicio al momento de asignarlo (métricas)
      data.priceAtTime = assignedService ? assignedService.price : null;
    }
    if (dto.notes !== undefined) {
      data.notes = dto.notes;
    }
    if (dto.durationMinutes !== undefined) {
      const slotMinutes = existing.employee.slotMinutes;
      const slots = dto.durationMinutes / slotMinutes;
      if (
        !Number.isInteger(dto.durationMinutes) ||
        !Number.isInteger(slots) ||
        slots < 1 ||
        slots > 1 + MAX_EXTRA_SLOTS
      ) {
        throw new BadRequestException(
          `Duration must be a multiple of ${slotMinutes} minutes, between 1 and ${1 + MAX_EXTRA_SLOTS} slots`,
        );
      }

      const newEndsAt = new Date(
        existing.startsAt.getTime() + dto.durationMinutes * 60_000,
      );

      if (
        !isWithinWorkingHours(
          existing.employee.availability as WorkingHours,
          existing.startsAt,
          newEndsAt,
          envs.businessTimezone,
        )
      ) {
        throw new BadRequestException(
          'Appointment is outside employee working hours',
        );
      }

      if (newEndsAt > existing.endsAt) {
        const isAvailable = await this.appointmentsRepository.checkAvailability(
          existing.employeeId,
          existing.startsAt,
          newEndsAt,
          id,
        );
        if (!isAvailable) {
          throw new ConflictException('Next slot is already occupied');
        }
      }

      data.endsAt = newEndsAt;
      // Cantidad de bloques extra ocupados respecto del slot base
      data.extendedSlots = Math.max(0, slots - 1);
    }

    try {
      // Al completar el turno, actualizar lastVisitAt del cliente en una transacción
      const markCompleted = dto.status === 'COMPLETED';
      const updated = markCompleted
        ? await this.appointmentsRepository.updateAppointmentWithLastVisit(
            id,
            data,
            existing.startsAt,
          )
        : await this.appointmentsRepository.updateAppointment(id, data);
      if (!updated) {
        throw new NotFoundException('Appointment not found');
      }
      return updated;
    } catch (error) {
      if (isOverlapError(error)) {
        throw new ConflictException(
          'That time slot is already occupied for this employee',
        );
      }
      throw error;
    }
  }

  // Devuelve los próximos slots contiguos libres para extender un turno
  async getExtendable(id: string, user?: AuthenticatedUser) {
    const existing = await this.appointmentsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Appointment not found');
    }

    const scopeEmployeeId = await this.resolveEmployeeScope(user);
    if (scopeEmployeeId && existing.employeeId !== scopeEmployeeId) {
      throw new ForbiddenException('You can only access your own appointments');
    }

    const maxExtraSlots = Math.max(0, MAX_EXTRA_SLOTS - existing.extendedSlots);
    const nextSlots: { start: string; end: string }[] = [];

    if (existing.status === 'PENDING' || existing.status === 'CONFIRMED') {
      const slotMs = existing.employee.slotMinutes * 60_000;
      let cursor = new Date(existing.endsAt);

      for (let i = 0; i < maxExtraSlots; i += 1) {
        const slotEnd = new Date(cursor.getTime() + slotMs);
        const withinHours = isWithinWorkingHours(
          existing.employee.availability as WorkingHours,
          cursor,
          slotEnd,
          envs.businessTimezone,
        );
        if (!withinHours) break;

        const isAvailable = await this.appointmentsRepository.checkAvailability(
          existing.employeeId,
          cursor,
          slotEnd,
          id,
        );
        if (!isAvailable) break;

        nextSlots.push({
          start: cursor.toISOString(),
          end: slotEnd.toISOString(),
        });
        cursor = slotEnd;
      }
    }

    return { maxExtraSlots, nextSlots };
  }

  // Extiende un turno sumando slots contiguos
  async extendAppointment(id: string, slots: number, user?: AuthenticatedUser) {
    if (!Number.isInteger(slots) || slots < 1 || slots > MAX_EXTRA_SLOTS) {
      throw new BadRequestException(
        `Slots must be an integer between 1 and ${MAX_EXTRA_SLOTS}`,
      );
    }

    const existing = await this.appointmentsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Appointment not found');
    }

    const scopeEmployeeId = await this.resolveEmployeeScope(user);
    if (scopeEmployeeId && existing.employeeId !== scopeEmployeeId) {
      throw new ForbiddenException('You can only modify your own appointments');
    }

    if (existing.status !== 'PENDING' && existing.status !== 'CONFIRMED') {
      throw new ConflictException(
        'Only pending or confirmed appointments can be extended',
      );
    }

    if (existing.extendedSlots + slots > MAX_EXTRA_SLOTS) {
      throw new BadRequestException(
        `An appointment can be extended at most ${MAX_EXTRA_SLOTS} slots in total`,
      );
    }

    const newEndsAt = new Date(
      existing.endsAt.getTime() +
        slots * existing.employee.slotMinutes * 60_000,
    );

    if (
      !isWithinWorkingHours(
        existing.employee.availability as WorkingHours,
        existing.startsAt,
        newEndsAt,
        envs.businessTimezone,
      )
    ) {
      throw new BadRequestException(
        'Appointment is outside employee working hours',
      );
    }

    try {
      const updated = await this.appointmentsRepository.extendAppointment(
        id,
        existing.employeeId,
        existing.startsAt,
        newEndsAt,
        slots,
      );
      if (!updated) {
        throw new ConflictException('Next slot is already occupied');
      }
      return updated;
    } catch (error) {
      if (isOverlapError(error)) {
        throw new ConflictException('Next slot is already occupied');
      }
      throw error;
    }
  }

  // ── Portal público ──────────────────────────────────────────────────────

  // Próximos turnos activos de un cliente por teléfono
  findUpcomingByPhone(phone: string) {
    return this.appointmentsRepository.findUpcomingByPhone(phone, new Date());
  }

  // Turno por id verificando el teléfono del cliente
  findByIdAndPhone(id: string, phone: string) {
    return this.appointmentsRepository.findByIdAndPhone(id, phone);
  }

  // Cancela un turno (usado por el portal público tras validar el teléfono)
  async cancelAppointment(id: string) {
    const updated = await this.appointmentsRepository.updateAppointment(id, {
      status: 'CANCELLED',
    });
    if (!updated) {
      throw new NotFoundException('Appointment not found');
    }
    return updated;
  }

  // Elimina un turno por su ID
  async removeAppointment(id: string) {
    const existing = await this.appointmentsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Appointment not found');
    }

    const payment = await this.appointmentsRepository.findPayment(id);
    if (payment) {
      throw new ConflictException(
        'Appointment with a payment cannot be deleted',
      );
    }

    const deletedAppointment =
      await this.appointmentsRepository.removeAppointment(id);

    if (!deletedAppointment) {
      throw new NotFoundException('Appointment not found');
    }

    return deletedAppointment;
  }
}
