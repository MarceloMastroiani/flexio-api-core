import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppointmentsService } from './appointments.service';
import { AppointmentsRepository } from './appointments.repository';
import { EmployeesService } from '../employees/employees.service';
import { CustomersService } from '../customers/customers.service';
import { ServicesService } from '../services/services.service';
import { envs } from '../common/configs/envs';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingVerificationService } from '../booking-verification/booking-verification.service';

// Mock parcial del helper de disponibilidad para hacer el test determinista
vi.mock('./helpers/availability.helper', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('./helpers/availability.helper')>();
  return {
    ...actual,
    calculateAvailableSlots: vi.fn(),
  };
});

import { calculateAvailableSlots } from './helpers/availability.helper';

describe('AppointmentsService', () => {
  let service: AppointmentsService;

  const repo = {
    getEmployeeWithAvailability: vi.fn(),
    getBusyAppointments: vi.fn(),
    checkAvailability: vi.fn(),
    createAppointment: vi.fn(),
    findAllAppointments: vi.fn(),
    findById: vi.fn(),
    findToday: vi.fn(),
    findPaged: vi.fn(),
    updateAppointment: vi.fn(),
    updateAppointmentWithLastVisit: vi.fn(),
    extendAppointment: vi.fn(),
    findPayment: vi.fn(),
    removeAppointment: vi.fn(),
  };
  const employees = {
    findOneEmployee: vi.fn(),
    findEmployeeByUserId: vi.fn(),
  };
  const customers = { findOneCustomer: vi.fn() };
  const services = { findOneService: vi.fn() };
  const notifications = { sendConfirmation: vi.fn() };
  const bookingVerifications = {
    findActiveBusyRanges: vi.fn(),
    hasActiveOverlap: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    bookingVerifications.findActiveBusyRanges.mockResolvedValue([]);
    bookingVerifications.hasActiveOverlap.mockResolvedValue(false);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AppointmentsService,
        { provide: AppointmentsRepository, useValue: repo },
        { provide: EmployeesService, useValue: employees },
        { provide: CustomersService, useValue: customers },
        { provide: ServicesService, useValue: services },
        { provide: NotificationsService, useValue: notifications },
        {
          provide: BookingVerificationService,
          useValue: bookingVerifications,
        },
      ],
    }).compile();

    service = moduleRef.get(AppointmentsService);
  });

  describe('createAppointment', () => {
    // Miércoles 2026-12-02; ahora fijado el martes 2026-12-01.
    const startsAt = '2026-12-02T12:00:00.000Z'; // 09:00 local (-03)
    const employee = {
      id: 'e1',
      slotMinutes: 30,
      availability: { wed: [{ start: '09:00', end: '11:00' }] },
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:00:00.000Z'));
      employees.findOneEmployee.mockResolvedValue(employee);
      customers.findOneCustomer.mockResolvedValue({ id: 'c1', name: 'X' });
      repo.checkAvailability.mockResolvedValue(true);
      repo.createAppointment.mockResolvedValue({ id: 'a1' });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('usa slotMinutes del empleado como duración por defecto', async () => {
      await service.createAppointment({
        customerId: 'c1',
        employeeId: 'e1',
        startsAt,
      });

      expect(repo.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({
          startsAt: new Date(startsAt),
          endsAt: new Date('2026-12-02T12:30:00.000Z'),
        }),
      );
    });

    it('usa durationMinutes si se envía', async () => {
      await service.createAppointment({
        customerId: 'c1',
        employeeId: 'e1',
        startsAt,
        durationMinutes: 60,
      });

      expect(repo.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({
          endsAt: new Date('2026-12-02T13:00:00.000Z'),
        }),
      );
    });

    it('acepta un slot válido', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
        }),
      ).resolves.toEqual({ id: 'a1' });
    });

    it('lanza 409 si el horario está ocupado', async () => {
      repo.checkAvailability.mockResolvedValue(false);

      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('lanza 409 si hay una verificación pública pendiente solapada', async () => {
      bookingVerifications.hasActiveOverlap.mockResolvedValue(true);

      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.createAppointment).not.toHaveBeenCalled();
    });

    it('lanza 404 si el empleado no existe', async () => {
      employees.findOneEmployee.mockResolvedValue(null);

      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'x',
          startsAt,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('envía confirmación si el cliente tiene email', async () => {
      repo.createAppointment.mockResolvedValue({
        id: 'a1',
        customer: { email: 'cliente@mail.com' },
      });
      notifications.sendConfirmation.mockResolvedValue(undefined);

      await service.createAppointment({
        customerId: 'c1',
        employeeId: 'e1',
        startsAt,
      });
      await Promise.resolve();

      expect(notifications.sendConfirmation).toHaveBeenCalledWith('a1');
    });

    it('no envía confirmación si el cliente no tiene email', async () => {
      repo.createAppointment.mockResolvedValue({
        id: 'a1',
        customer: { email: null },
      });

      await service.createAppointment({
        customerId: 'c1',
        employeeId: 'e1',
        startsAt,
      });

      expect(notifications.sendConfirmation).not.toHaveBeenCalled();
    });

    it('un fallo al enviar confirmación no rompe la reserva', async () => {
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      repo.createAppointment.mockResolvedValue({
        id: 'a1',
        customer: { email: 'cliente@mail.com' },
      });
      notifications.sendConfirmation.mockRejectedValue(new Error('mail down'));

      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
        }),
      ).resolves.toMatchObject({ id: 'a1' });
      await Promise.resolve();
      await Promise.resolve();

      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('mapea la violación 23P01 anidada de Prisma a 409', async () => {
      repo.createAppointment.mockRejectedValue({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: '23P01' } } },
      });

      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rechaza un turno en el pasado', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt: '2026-11-30T12:00:00.000Z',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza un turno fuera del horario laboral', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt: '2026-12-02T15:00:00.000Z', // 12:00 local
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza un turno que cruza el fin del rango horario', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt: '2026-12-02T13:30:00.000Z', // 10:30 local
          durationMinutes: 60, // hasta 11:30 local
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza una duración que no es múltiplo de slotMinutes', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
          durationMinutes: 45,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza una duración mayor a 1 + MAX_EXTRA_SLOTS slots', async () => {
      await expect(
        service.createAppointment({
          customerId: 'c1',
          employeeId: 'e1',
          startsAt,
          durationMinutes: 30 * 6,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('updateAppointment', () => {
    const existing = {
      id: 'a1',
      startsAt: new Date('2026-12-02T10:00:00.000Z'),
      endsAt: new Date('2026-12-02T10:30:00.000Z'),
      status: 'PENDING',
      serviceId: null,
      customerId: 'c1',
      employeeId: 'e1',
      extendedSlots: 0,
      employee: {
        slotMinutes: 30,
        availability: { wed: [{ start: '06:00', end: '18:00' }] },
      },
    };

    it('asigna un servicio mediante la relación', async () => {
      repo.findById.mockResolvedValue(existing);
      services.findOneService.mockResolvedValue({
        id: 's1',
        name: 'Corte',
        price: 6500,
        active: true,
      });
      repo.updateAppointment.mockResolvedValue({ ...existing });

      await service.updateAppointment('a1', { serviceId: 's1' });

      expect(services.findOneService).toHaveBeenCalledWith('s1');
      expect(repo.updateAppointment).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({
          service: { connect: { id: 's1' } },
          priceAtTime: 6500,
        }),
      );
    });

    it('permite asignar un servicio en un turno COMPLETED', async () => {
      repo.findById.mockResolvedValue({ ...existing, status: 'COMPLETED' });
      services.findOneService.mockResolvedValue({
        id: 's1',
        name: 'Corte',
        price: 6500,
        active: true,
      });
      repo.updateAppointment.mockResolvedValue({ ...existing });

      await service.updateAppointment('a1', { serviceId: 's1' });

      expect(repo.updateAppointment).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ priceAtTime: 6500 }),
      );
    });

    it('rechaza asignar un servicio en un turno CANCELLED', async () => {
      repo.findById.mockResolvedValue({ ...existing, status: 'CANCELLED' });

      await expect(
        service.updateAppointment('a1', { serviceId: 's1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(services.findOneService).not.toHaveBeenCalled();
    });

    it('propaga 404 si el servicio no existe', async () => {
      repo.findById.mockResolvedValue(existing);
      services.findOneService.mockRejectedValue(
        new NotFoundException('Service not found'),
      );

      await expect(
        service.updateAppointment('a1', { serviceId: 'missing' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rechaza asignar un servicio inactivo', async () => {
      repo.findById.mockResolvedValue(existing);
      services.findOneService.mockResolvedValue({
        id: 's1',
        name: 'Corte',
        price: 6500,
        active: false,
      });

      await expect(
        service.updateAppointment('a1', { serviceId: 's1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.updateAppointment).not.toHaveBeenCalled();
    });

    it('al completar usa la transacción que actualiza lastVisitAt', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.updateAppointmentWithLastVisit.mockResolvedValue({ ...existing });

      await service.updateAppointment('a1', { status: 'COMPLETED' });

      expect(repo.updateAppointmentWithLastVisit).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ status: 'COMPLETED' }),
        existing.startsAt,
      );
      expect(repo.updateAppointment).not.toHaveBeenCalled();
    });

    it('extiende la duración recalculando endsAt', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.checkAvailability.mockResolvedValue(true);
      repo.updateAppointment.mockResolvedValue({ ...existing });

      await service.updateAppointment('a1', { durationMinutes: 60 });

      expect(repo.updateAppointment).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({
          endsAt: new Date('2026-12-02T11:00:00.000Z'),
        }),
      );
    });

    it('rechaza durationMinutes que no es múltiplo de slotMinutes', async () => {
      repo.findById.mockResolvedValue(existing);

      await expect(
        service.updateAppointment('a1', { durationMinutes: 45 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza durationMinutes fuera del horario laboral', async () => {
      repo.findById.mockResolvedValue({
        ...existing,
        employee: {
          slotMinutes: 30,
          availability: { wed: [{ start: '06:00', end: '07:30' }] },
        },
      });

      await expect(
        service.updateAppointment('a1', { durationMinutes: 60 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza extender durationMinutes si el siguiente slot está ocupado', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.checkAvailability.mockResolvedValue(false);

      await expect(
        service.updateAppointment('a1', { durationMinutes: 60 }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('lanza 404 si el turno no existe', async () => {
      repo.findById.mockResolvedValue(null);

      await expect(
        service.updateAppointment('x', { status: 'CONFIRMED' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    const staffUser = {
      userId: 'u1',
      email: 'staff@mail.com',
      role: 'STAFF' as const,
      mustChangePassword: false,
    };

    it('STAFF no puede modificar un turno de otro empleado', async () => {
      repo.findById.mockResolvedValue(existing);
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e-otro' });

      await expect(
        service.updateAppointment('a1', { status: 'CONFIRMED' }, staffUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.updateAppointment).not.toHaveBeenCalled();
    });

    it('STAFF puede modificar un turno propio', async () => {
      repo.findById.mockResolvedValue(existing);
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e1' });
      repo.updateAppointment.mockResolvedValue({ ...existing });

      await service.updateAppointment('a1', { status: 'CONFIRMED' }, staffUser);

      expect(repo.updateAppointment).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ status: 'CONFIRMED' }),
      );
    });
  });

  describe('transiciones de estado', () => {
    const base = {
      id: 'a1',
      startsAt: new Date('2026-12-02T10:00:00.000Z'),
      endsAt: new Date('2026-12-02T10:30:00.000Z'),
      serviceId: null,
      customerId: 'c1',
      employeeId: 'e1',
      extendedSlots: 0,
      employee: {
        slotMinutes: 30,
        availability: { wed: [{ start: '06:00', end: '18:00' }] },
      },
    };

    it.each([
      ['PENDING', 'CONFIRMED'],
      ['PENDING', 'COMPLETED'],
      ['PENDING', 'CANCELLED'],
      ['CONFIRMED', 'COMPLETED'],
      ['CONFIRMED', 'CANCELLED'],
    ])('permite %s -> %s', async (from, to) => {
      repo.findById.mockResolvedValue({ ...base, status: from });
      repo.updateAppointment.mockResolvedValue({ ...base, status: to });
      repo.updateAppointmentWithLastVisit.mockResolvedValue({
        ...base,
        status: to,
      });

      await expect(
        service.updateAppointment('a1', {
          status: to as 'CONFIRMED' | 'COMPLETED' | 'CANCELLED',
        }),
      ).resolves.toMatchObject({ status: to });
    });

    it.each([
      ['COMPLETED', 'CONFIRMED'],
      ['COMPLETED', 'CANCELLED'],
      ['CANCELLED', 'PENDING'],
      ['CANCELLED', 'COMPLETED'],
    ])('rechaza con 409 %s -> %s', async (from, to) => {
      repo.findById.mockResolvedValue({ ...base, status: from });

      await expect(
        service.updateAppointment('a1', {
          status: to as 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.updateAppointment).not.toHaveBeenCalled();
    });
  });

  describe('removeAppointment', () => {
    const existing = { id: 'a1', customerId: 'c1' };

    it('409 si el turno tiene pago', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.findPayment.mockResolvedValue({ id: 'p1' });

      await expect(service.removeAppointment('a1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repo.removeAppointment).not.toHaveBeenCalled();
    });

    it('borra un turno sin pago', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.findPayment.mockResolvedValue(null);
      repo.removeAppointment.mockResolvedValue(existing);

      await expect(service.removeAppointment('a1')).resolves.toEqual(existing);
    });

    it('404 si el turno no existe', async () => {
      repo.findById.mockResolvedValue(null);

      await expect(service.removeAppointment('a1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('listas vacías', () => {
    it('findAllAppointments devuelve []', async () => {
      repo.findAllAppointments.mockResolvedValue([]);
      await expect(service.findAllAppointments()).resolves.toEqual([]);
    });

    it('findToday devuelve []', async () => {
      repo.findToday.mockResolvedValue([]);
      await expect(service.findToday()).resolves.toEqual([]);
    });
  });

  describe('extender turno', () => {
    const existing = {
      id: 'a1',
      startsAt: new Date('2026-12-02T10:00:00.000Z'),
      endsAt: new Date('2026-12-02T10:30:00.000Z'),
      status: 'PENDING',
      serviceId: null,
      customerId: 'c1',
      employeeId: 'e1',
      extendedSlots: 0,
      employee: {
        slotMinutes: 30,
        availability: { wed: [{ start: '06:00', end: '18:00' }] },
      },
    };
    const staffUser = {
      userId: 'u1',
      email: 'staff@mail.com',
      role: 'STAFF' as const,
      mustChangePassword: false,
    };

    it('devuelve los próximos slots contiguos libres', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.checkAvailability.mockResolvedValue(true);

      const res = await service.getExtendable('a1');

      expect(res.maxExtraSlots).toBe(4);
      expect(res.nextSlots).toEqual([
        {
          start: '2026-12-02T10:30:00.000Z',
          end: '2026-12-02T11:00:00.000Z',
        },
        {
          start: '2026-12-02T11:00:00.000Z',
          end: '2026-12-02T11:30:00.000Z',
        },
        {
          start: '2026-12-02T11:30:00.000Z',
          end: '2026-12-02T12:00:00.000Z',
        },
        {
          start: '2026-12-02T12:00:00.000Z',
          end: '2026-12-02T12:30:00.000Z',
        },
      ]);
      expect(repo.checkAvailability).toHaveBeenCalledWith(
        'e1',
        expect.any(Date),
        expect.any(Date),
        'a1',
      );
    });

    it('corta la lista cuando el siguiente slot está ocupado', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.checkAvailability
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      const res = await service.getExtendable('a1');

      expect(res.nextSlots).toHaveLength(1);
    });

    it('extiende el turno sumando slots', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.extendAppointment.mockResolvedValue({
        ...existing,
        extendedSlots: 2,
      });

      const res = await service.extendAppointment('a1', 2);

      expect(repo.extendAppointment).toHaveBeenCalledWith(
        'a1',
        'e1',
        existing.startsAt,
        new Date('2026-12-02T11:30:00.000Z'),
        2,
      );
      expect(res).toMatchObject({ extendedSlots: 2 });
    });

    it('409 si el siguiente slot está ocupado', async () => {
      repo.findById.mockResolvedValue(existing);
      repo.extendAppointment.mockResolvedValue(null);

      await expect(service.extendAppointment('a1', 1)).rejects.toThrow(
        'Next slot is already occupied',
      );
    });

    it('400 si la extensión sale del horario laboral', async () => {
      repo.findById.mockResolvedValue({
        ...existing,
        employee: {
          slotMinutes: 30,
          availability: { wed: [{ start: '06:00', end: '07:30' }] },
        },
      });

      await expect(service.extendAppointment('a1', 1)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('400 si excede el máximo total de slots extra', async () => {
      repo.findById.mockResolvedValue({ ...existing, extendedSlots: 4 });

      await expect(service.extendAppointment('a1', 1)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('409 si el turno no está PENDING ni CONFIRMED', async () => {
      repo.findById.mockResolvedValue({ ...existing, status: 'COMPLETED' });

      await expect(service.extendAppointment('a1', 1)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('403 si STAFF intenta extender un turno ajeno', async () => {
      repo.findById.mockResolvedValue(existing);
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e-otro' });

      await expect(
        service.extendAppointment('a1', 1, staffUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.extendAppointment).not.toHaveBeenCalled();
    });

    it('403 si STAFF consulta extendable de un turno ajeno', async () => {
      repo.findById.mockResolvedValue(existing);
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e-otro' });

      await expect(
        service.getExtendable('a1', staffUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('getAvailableSlots', () => {
    it('calcula slots usando el slotMinutes del empleado', async () => {
      repo.getEmployeeWithAvailability.mockResolvedValue({
        id: 'e1',
        slotMinutes: 45,
        availability: { wed: [{ start: '09:00', end: '10:00' }] },
      });
      repo.getBusyAppointments.mockResolvedValue([]);
      vi.mocked(calculateAvailableSlots).mockReturnValue([
        { start: '2026-12-02T09:00:00.000Z', end: '2026-12-02T09:45:00.000Z' },
      ]);

      const slots = await service.getAvailableSlots({
        employeeId: 'e1',
        date: '2026-12-02',
      });

      expect(vi.mocked(calculateAvailableSlots)).toHaveBeenCalledWith(
        '2026-12-02',
        expect.anything(),
        45,
        [],
        envs.businessTimezone,
      );
      expect(slots).toHaveLength(1);
    });

    it('incluye verificaciones pendientes activas como rangos ocupados', async () => {
      repo.getEmployeeWithAvailability.mockResolvedValue({
        id: 'e1',
        slotMinutes: 30,
        availability: { wed: [{ start: '09:00', end: '11:00' }] },
      });
      const busyAppointment = {
        startsAt: new Date('2026-12-02T12:00:00.000Z'),
        endsAt: new Date('2026-12-02T12:30:00.000Z'),
      };
      const pendingVerification = {
        startsAt: new Date('2026-12-02T12:30:00.000Z'),
        endsAt: new Date('2026-12-02T13:00:00.000Z'),
      };
      repo.getBusyAppointments.mockResolvedValue([busyAppointment]);
      bookingVerifications.findActiveBusyRanges.mockResolvedValue([
        pendingVerification,
      ]);
      vi.mocked(calculateAvailableSlots).mockReturnValue([]);

      await service.getAvailableSlots({
        employeeId: 'e1',
        date: '2026-12-02',
      });

      expect(bookingVerifications.findActiveBusyRanges).toHaveBeenCalledWith(
        'e1',
        new Date('2026-12-02T03:00:00.000Z'),
        new Date('2026-12-03T03:00:00.000Z'),
      );
      expect(vi.mocked(calculateAvailableSlots)).toHaveBeenCalledWith(
        '2026-12-02',
        expect.anything(),
        30,
        [
          { start: busyAppointment.startsAt, end: busyAppointment.endsAt },
          {
            start: pendingVerification.startsAt,
            end: pendingVerification.endsAt,
          },
        ],
        envs.businessTimezone,
      );
    });

    it('lanza 404 si el empleado no existe', async () => {
      repo.getEmployeeWithAvailability.mockResolvedValue(null);

      await expect(
        service.getAvailableSlots({ employeeId: 'x', date: '2026-12-02' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('findPaged', () => {
    it('usa paginación por defecto y sin filtros de fecha', async () => {
      repo.findPaged.mockResolvedValue({ items: [], total: 0 });

      const res = await service.findPaged({});

      expect(repo.findPaged).toHaveBeenCalledWith({
        where: {},
        skip: 0,
        take: 20,
        order: 'asc',
      });
      expect(res).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    });

    it('convierte from/to a rango UTC', async () => {
      repo.findPaged.mockResolvedValue({ items: [], total: 0 });

      await service.findPaged({ from: '2026-01-01', to: '2026-01-31' });

      // Argentina (UTC-3): 00:00 local = 03:00 UTC
      expect(repo.findPaged).toHaveBeenCalledWith({
        where: {
          startsAt: {
            gte: new Date('2026-01-01T03:00:00.000Z'),
            lt: new Date('2026-02-01T03:00:00.000Z'),
          },
        },
        skip: 0,
        take: 20,
        order: 'asc',
      });
    });

    it('aplica filtros y paginación', async () => {
      repo.findPaged.mockResolvedValue({ items: [], total: 100 });

      const res = await service.findPaged({
        status: 'CONFIRMED',
        employeeId: 'e1',
        serviceId: 's1',
        q: 'Messi',
        page: 2,
        pageSize: 50,
        order: 'desc',
      });

      expect(repo.findPaged).toHaveBeenCalledWith({
        where: {
          status: 'CONFIRMED',
          employeeId: 'e1',
          serviceId: 's1',
          OR: [
            { customer: { name: { contains: 'Messi', mode: 'insensitive' } } },
            { customer: { phone: { contains: 'Messi' } } },
          ],
        },
        skip: 50,
        take: 50,
        order: 'desc',
      });
      expect(res).toEqual({ items: [], total: 100, page: 2, pageSize: 50 });
    });

    it('withoutService filtra serviceId null', async () => {
      repo.findPaged.mockResolvedValue({ items: [], total: 0 });

      await service.findPaged({ withoutService: true });

      expect(repo.findPaged).toHaveBeenCalledWith({
        where: { serviceId: null },
        skip: 0,
        take: 20,
        order: 'asc',
      });
    });

    it('STAFF solo ve su propio empleado e ignora el filtro de la query', async () => {
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e-own' });
      repo.findPaged.mockResolvedValue({ items: [], total: 0 });

      await service.findPaged(
        { employeeId: 'e-otro' },
        {
          userId: 'u1',
          email: 'staff@mail.com',
          role: 'STAFF',
          mustChangePassword: false,
        },
      );

      expect(employees.findEmployeeByUserId).toHaveBeenCalledWith('u1');
      expect(repo.findPaged).toHaveBeenCalledWith(
        expect.objectContaining({ where: { employeeId: 'e-own' } }),
      );
    });

    it('STAFF sin empleado vinculado recibe 403', async () => {
      employees.findEmployeeByUserId.mockResolvedValue(null);

      await expect(
        service.findPaged(
          {},
          {
            userId: 'u1',
            email: 'staff@mail.com',
            role: 'STAFF',
            mustChangePassword: false,
          },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('findToday', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('STAFF solo recibe los turnos de su empleado', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00.000Z'));
      employees.findEmployeeByUserId.mockResolvedValue({ id: 'e-own' });
      repo.findToday.mockResolvedValue([]);

      await service.findToday({
        userId: 'u1',
        email: 'staff@mail.com',
        role: 'STAFF',
        mustChangePassword: false,
      });

      expect(repo.findToday).toHaveBeenCalledWith(
        new Date('2026-08-01T03:00:00.000Z'),
        new Date('2026-08-02T03:00:00.000Z'),
        'e-own',
      );
    });

    it('ADMIN recibe todos los turnos', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00.000Z'));
      repo.findToday.mockResolvedValue([]);

      await service.findToday({
        userId: 'admin',
        email: 'admin@mail.com',
        role: 'ADMIN',
        mustChangePassword: false,
      });

      expect(repo.findToday).toHaveBeenCalledWith(
        new Date('2026-08-01T03:00:00.000Z'),
        new Date('2026-08-02T03:00:00.000Z'),
        undefined,
      );
    });

    it('cerca de la medianoche local sigue usando el día local del negocio', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      // 2026-08-02T02:30Z = 2026-08-01 23:30 en UTC-3
      vi.setSystemTime(new Date('2026-08-02T02:30:00.000Z'));
      repo.findToday.mockResolvedValue([]);

      await service.findToday();

      expect(repo.findToday).toHaveBeenCalledWith(
        new Date('2026-08-01T03:00:00.000Z'),
        new Date('2026-08-02T03:00:00.000Z'),
        undefined,
      );
    });
  });
});
