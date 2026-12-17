import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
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
import { Prisma } from '../../generated/prisma/client';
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

export const MAX_EXTRA_SLOTS = 4;

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly employeesService: EmployeesService,
    private readonly customersService: CustomersService,
    private readonly servicesService: ServicesService,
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

    const busyAppointments =
      await this.appointmentsRepository.getBusyAppointments(
        employeeId,
        range.fromUtc,
        range.toUtcExclusive,
      );

    const busyRanges = busyAppointments.map((a) => ({
      start: a.startsAt,
      end: a.endsAt,
    }));

    return calculateAvailableSlots(
      date,
      employee.availability as Record<string, { start: string; end: string }[]>,
      employee.slotMinutes,
      busyRanges,
      envs.businessTimezone,
    );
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

    const slotMinutes = employee.slotMinutes;
    const durationMinutes = createAppointmentDto.durationMinutes ?? slotMinutes;
    const slots = durationMinutes / slotMinutes;

    if (
      !Number.isInteger(durationMinutes) ||
      !Number.isInteger(slots) ||
      slots < 1 ||
      slots > 1 + MAX_EXTRA_SLOTS
    ) {
      throw new BadRequestException(
        `Duration must be a multiple of ${slotMinutes} minutes, between 1 and ${1 + MAX_EXTRA_SLOTS} slots`,
      );
    }

    const startsAt = new Date(createAppointmentDto.startsAt);
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('Invalid startsAt');
    }
    if (startsAt.getTime() < Date.now()) {
      throw new BadRequestException('Appointment cannot be in the past');
    }

    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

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

    const isAvailable = await this.appointmentsRepository.checkAvailability(
      createAppointmentDto.employeeId,
      startsAt,
      endsAt,
    );

    if (!isAvailable) {
      throw new ConflictException(
        'That time slot is already occupied for this employee',
      );
    }

    try {
      return await this.appointmentsRepository.createAppointment({
        employeeId: createAppointmentDto.employeeId,
        customerId: createAppointmentDto.customerId,
        startsAt,
        endsAt,
        notes: createAppointmentDto.notes ?? undefined,
      });
    } catch (error) {
      if (this.isOverlapError(error)) {
        throw new ConflictException(
          'That time slot is already occupied for this employee',
        );
      }
      throw error;
    }
  }

  // Obtiene todos los turnos
  async findAllAppointments() {
    const appointments =
      await this.appointmentsRepository.findAllAppointments();

    if (!appointments) {
      throw new HttpException('No appointments found', HttpStatus.NOT_FOUND);
    }

    return appointments;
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

  // Obtiene todos los turnos de hoy (STAFF: solo los de su empleado)
  async findToday(user?: AuthenticatedUser) {
    const scopeEmployeeId = await this.resolveEmployeeScope(user);
    const appointmentsToday = await this.appointmentsRepository.findToday(
      scopeEmployeeId ?? undefined,
    );

    if (!appointmentsToday) {
      throw new HttpException('No appointments found', HttpStatus.NOT_FOUND);
    }

    return appointmentsToday;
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
      const newEndsAt = new Date(
        existing.startsAt.getTime() + dto.durationMinutes * 60_000,
      );
      data.endsAt = newEndsAt;

      // Cantidad de bloques extra ocupados al extender el turno
      const slotMs = (existing.employee.slotMinutes ?? 30) * 60_000;
      const extraSlots = Math.round(
        (newEndsAt.getTime() - existing.endsAt.getTime()) / slotMs,
      );
      if (extraSlots > 0) {
        data.extendedSlots = { increment: extraSlots };
      }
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
      if (this.isOverlapError(error)) {
        throw new ConflictException(
          'Ese horario ya está ocupado para este empleado',
        );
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
    const deletedAppointment =
      await this.appointmentsRepository.removeAppointment(id);

    if (!deletedAppointment) {
      throw new NotFoundException('Appointment not found');
    }

    return deletedAppointment;
  }

  private isOverlapError(error: unknown): boolean {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
      return false;
    }
    const message = (error.meta as { message?: unknown } | undefined)?.message;
    return (
      typeof message === 'string' &&
      message.includes('no_overlapping_appointments')
    );
  }
}
