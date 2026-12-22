import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicService } from './public.service';
import { EmployeesService } from '../employees/employees.service';
import { CustomersService } from '../customers/customers.service';
import { AppointmentsService } from '../appointments/appointments.service';
import { BookingVerificationService } from '../booking-verification/booking-verification.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TurnstileService } from './turnstile.service';

async function expectHttpStatus(
  promise: Promise<unknown>,
  status: number,
  message?: string,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(HttpException);
  const httpError = caught as HttpException;
  expect(httpError.getStatus()).toBe(status);
  if (message !== undefined) {
    expect(httpError.message).toBe(message);
  }
}

describe('PublicService', () => {
  let service: PublicService;

  const employees = {
    findPublicEmployees: vi.fn(),
    findOneEmployee: vi.fn(),
  };
  const customers = {
    findByPhone: vi.fn(),
    findByEmail: vi.fn(),
    createCustomer: vi.fn(),
  };
  const appointments = {
    createAppointment: vi.fn(),
    findUpcomingByPhone: vi.fn(),
    findByIdAndPhone: vi.fn(),
    cancelAppointment: vi.fn(),
    assertSlotBookable: vi.fn(),
  };
  const bookingVerifications = {
    assertContactCanRequest: vi.fn(),
    createPending: vi.fn(),
    consumeToken: vi.fn(),
    deleteById: vi.fn(),
  };
  const notifications = {
    sendBookingVerification: vi.fn(),
  };
  const turnstile = {
    assertValid: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [
        PublicService,
        { provide: EmployeesService, useValue: employees },
        { provide: CustomersService, useValue: customers },
        { provide: AppointmentsService, useValue: appointments },
        {
          provide: BookingVerificationService,
          useValue: bookingVerifications,
        },
        { provide: NotificationsService, useValue: notifications },
        { provide: TurnstileService, useValue: turnstile },
      ],
    }).compile();

    service = moduleRef.get(PublicService);
  });

  describe('createBooking', () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const startsAt = new Date('2026-12-02T12:00:00.000Z');
    const endsAt = new Date('2026-12-02T12:30:00.000Z');
    const expiresAt = new Date('2026-12-01T12:15:00.000Z');
    const token = 'a'.repeat(43);
    const employee = {
      id: 'e1',
      name: 'Nito',
      slotMinutes: 30,
      availability: {},
    };
    const dto = {
      name: 'Ana',
      phone: ' 123 ',
      email: 'ANA@Mail.com',
      employeeId: 'e1',
      startsAt: startsAt.toISOString(),
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      turnstile.assertValid.mockResolvedValue(undefined);
      employees.findOneEmployee.mockResolvedValue(employee);
      bookingVerifications.assertContactCanRequest.mockResolvedValue(undefined);
      appointments.assertSlotBookable.mockResolvedValue({ startsAt, endsAt });
      bookingVerifications.createPending.mockResolvedValue({
        verification: { id: 'v1', expiresAt },
        token,
      });
      notifications.sendBookingVerification.mockResolvedValue(undefined);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('crea solo la verificación pendiente y envía el email (sin tocar clientes)', async () => {
      const result = await service.createBooking(dto, '1.2.3.4');

      expect(result).toEqual({
        message: 'Revisá tu email para confirmar tu turno.',
        expiresAt: expiresAt.toISOString(),
      });
      expect(turnstile.assertValid).toHaveBeenCalledWith(undefined, '1.2.3.4');
      expect(bookingVerifications.assertContactCanRequest).toHaveBeenCalledWith(
        { email: 'ana@mail.com', phone: '123' },
      );
      expect(appointments.assertSlotBookable).toHaveBeenCalledWith({
        employee,
        startsAt: dto.startsAt,
        durationMinutes: 30,
      });
      expect(bookingVerifications.createPending).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Ana',
          phone: '123',
          email: 'ana@mail.com',
          employeeId: 'e1',
          startsAt,
          endsAt,
        }),
      );
      expect(notifications.sendBookingVerification).toHaveBeenCalledWith({
        to: 'ana@mail.com',
        customerName: 'Ana',
        employeeName: 'Nito',
        startsAt,
        token,
        expiresInMinutes: 15,
      });
      expect(customers.findByPhone).not.toHaveBeenCalled();
      expect(customers.findByEmail).not.toHaveBeenCalled();
      expect(customers.createCustomer).not.toHaveBeenCalled();
      expect(appointments.createAppointment).not.toHaveBeenCalled();
    });

    it('la respuesta es idéntica exista o no un cliente con ese email/teléfono', async () => {
      const first = await service.createBooking(dto);

      customers.findByPhone.mockResolvedValue({ id: 'c1' });
      customers.findByEmail.mockResolvedValue({ id: 'c1' });
      const second = await service.createBooking(dto);

      expect(second).toEqual(first);
      expect(Object.keys(first).sort()).toEqual(['expiresAt', 'message']);
      expect(customers.findByPhone).not.toHaveBeenCalled();
      expect(customers.findByEmail).not.toHaveBeenCalled();
    });

    it('honeypot website completo: 202 idéntico sin efectos secundarios', async () => {
      const result = await service.createBooking({
        ...dto,
        website: 'http://spam.example',
      });

      expect(result).toEqual({
        message: 'Revisá tu email para confirmar tu turno.',
        expiresAt: expiresAt.toISOString(),
      });
      expect(turnstile.assertValid).not.toHaveBeenCalled();
      expect(
        bookingVerifications.assertContactCanRequest,
      ).not.toHaveBeenCalled();
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
      expect(notifications.sendBookingVerification).not.toHaveBeenCalled();
    });

    it('rechaza dominios de email descartables con 400', async () => {
      await expect(
        service.createBooking({ ...dto, email: 'ana@mailinator.com' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
    });

    it('propaga el rechazo de Turnstile sin crear nada', async () => {
      turnstile.assertValid.mockRejectedValue(
        new BadRequestException('captcha inválido'),
      );

      await expect(
        service.createBooking({ ...dto, captchaToken: 'x' }, '1.2.3.4'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
    });

    it('propaga 429 de límites/cooldown sin crear nada', async () => {
      bookingVerifications.assertContactCanRequest.mockRejectedValue(
        new HttpException('límite', HttpStatus.TOO_MANY_REQUESTS),
      );

      await expectHttpStatus(
        service.createBooking(dto),
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(appointments.assertSlotBookable).not.toHaveBeenCalled();
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
    });

    it('propaga 409 del slot sin crear verificación', async () => {
      appointments.assertSlotBookable.mockRejectedValue(
        new ConflictException('ocupado'),
      );

      await expect(service.createBooking(dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
    });

    it('404 si el empleado no existe', async () => {
      employees.findOneEmployee.mockResolvedValue(null);

      await expect(service.createBooking(dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(bookingVerifications.createPending).not.toHaveBeenCalled();
    });

    it('si falla el mail borra la reserva pendiente, devuelve 503 y no loguea token/email', async () => {
      notifications.sendBookingVerification.mockRejectedValue(
        new Error('smtp down'),
      );
      bookingVerifications.deleteById.mockResolvedValue(undefined);
      const errorSpy = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(service.createBooking(dto)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );

      expect(bookingVerifications.deleteById).toHaveBeenCalledWith('v1');
      const logged = errorSpy.mock.calls
        .flat()
        .map((value) => String(value))
        .join(' ');
      expect(logged).not.toContain(token);
      expect(logged).not.toContain('ana@mail.com');
    });

    it('si falla el mail y también el rollback igual devuelve 503', async () => {
      notifications.sendBookingVerification.mockRejectedValue(
        new Error('smtp down'),
      );
      bookingVerifications.deleteById.mockRejectedValue(new Error('db down'));
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      await expect(service.createBooking(dto)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('verifyBooking', () => {
    const verification = {
      id: 'v1',
      name: 'Ana',
      phone: '123',
      email: 'ana@mail.com',
      notes: 'nota',
      employeeId: 'e1',
      startsAt: new Date('2026-12-02T12:00:00.000Z'),
      endsAt: new Date('2026-12-02T12:30:00.000Z'),
      expiresAt: new Date('2026-12-01T12:15:00.000Z'),
    };
    const appointment = {
      id: 'a1',
      startsAt: verification.startsAt,
      endsAt: verification.endsAt,
      status: 'PENDING',
      employee: { name: 'Nito' },
      customer: { id: 'c1' },
      notes: 'nota',
    };

    beforeEach(() => {
      bookingVerifications.consumeToken.mockResolvedValue(verification);
      customers.findByPhone.mockResolvedValue({ id: 'c1' });
      customers.findByEmail.mockResolvedValue(null);
      customers.createCustomer.mockResolvedValue({ id: 'c-new' });
      appointments.createAppointment.mockResolvedValue(appointment);
    });

    it('reutiliza el cliente por teléfono y devuelve solo los campos mínimos', async () => {
      const result = await service.verifyBooking({
        token: 'a'.repeat(43),
      });

      expect(bookingVerifications.consumeToken).toHaveBeenCalledWith(
        'a'.repeat(43),
      );
      expect(customers.findByPhone).toHaveBeenCalledWith('123');
      expect(customers.createCustomer).not.toHaveBeenCalled();
      expect(appointments.createAppointment).toHaveBeenCalledWith({
        customerId: 'c1',
        employeeId: 'e1',
        startsAt: verification.startsAt.toISOString(),
        notes: 'nota',
      });
      expect(result).toEqual({
        id: 'a1',
        startsAt: verification.startsAt,
        endsAt: verification.endsAt,
        employeeName: 'Nito',
        status: 'PENDING',
      });
      expect(Object.keys(result).sort()).toEqual([
        'employeeName',
        'endsAt',
        'id',
        'startsAt',
        'status',
      ]);
    });

    it('busca por email si no existe el teléfono', async () => {
      customers.findByPhone.mockResolvedValue(null);
      customers.findByEmail.mockResolvedValue({ id: 'c2' });

      await service.verifyBooking({ token: 'a'.repeat(43) });

      expect(customers.findByEmail).toHaveBeenCalledWith('ana@mail.com');
      expect(customers.createCustomer).not.toHaveBeenCalled();
      expect(appointments.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 'c2' }),
      );
    });

    it('crea el cliente si no existe por teléfono ni email', async () => {
      customers.findByPhone.mockResolvedValue(null);
      customers.findByEmail.mockResolvedValue(null);

      await service.verifyBooking({ token: 'a'.repeat(43) });

      expect(customers.createCustomer).toHaveBeenCalledWith({
        name: 'Ana',
        phone: '123',
        email: 'ana@mail.com',
      });
      expect(appointments.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 'c-new' }),
      );
    });

    it('ante P2002 reutiliza el cliente creado en paralelo', async () => {
      customers.findByPhone
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'c-race' });
      customers.findByEmail.mockResolvedValue(null);
      customers.createCustomer.mockRejectedValue({ code: 'P2002' });

      await service.verifyBooking({ token: 'a'.repeat(43) });

      expect(appointments.createAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 'c-race' }),
      );
    });

    it('token inválido/vencido/usado: 400 genérico sin crear turno', async () => {
      bookingVerifications.consumeToken.mockRejectedValue(
        new BadRequestException('Enlace inválido o vencido'),
      );

      await expectHttpStatus(
        service.verifyBooking({ token: 'a'.repeat(43) }),
        HttpStatus.BAD_REQUEST,
        'Enlace inválido o vencido',
      );
      expect(appointments.createAppointment).not.toHaveBeenCalled();
    });

    it('si el turno ya no está disponible propaga 409 y el token quedó consumido', async () => {
      appointments.createAppointment.mockRejectedValue(
        new ConflictException('ocupado'),
      );

      await expect(
        service.verifyBooking({ token: 'a'.repeat(43) }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(bookingVerifications.consumeToken).toHaveBeenCalledTimes(1);
    });
  });

  describe('listEmployees', () => {
    it('devuelve la lista reducida de empleados', async () => {
      employees.findPublicEmployees.mockResolvedValue([
        { id: 'e1', name: 'Nito' },
      ]);

      await expect(service.listEmployees()).resolves.toEqual([
        { id: 'e1', name: 'Nito' },
      ]);
    });
  });

  describe('listUpcoming', () => {
    afterEach(() => vi.useRealTimers());

    it('marca cancellable según el cutoff (2h por defecto)', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00Z')); // cutoff => 14:00

      appointments.findUpcomingByPhone.mockResolvedValue([
        {
          id: 'a1',
          startsAt: new Date('2026-08-01T20:00:00Z'),
          endsAt: new Date('2026-08-01T20:30:00Z'),
          status: 'CONFIRMED',
          employee: { name: 'Nito' },
        },
        {
          id: 'a2',
          startsAt: new Date('2026-08-01T13:00:00Z'),
          endsAt: new Date('2026-08-01T13:30:00Z'),
          status: 'CONFIRMED',
          employee: { name: 'Nito' },
        },
      ]);

      const res = await service.listUpcoming(' 123 ');

      expect(appointments.findUpcomingByPhone).toHaveBeenCalledWith('123');
      expect(res.items[0]).toMatchObject({
        id: 'a1',
        employeeName: 'Nito',
        cancellable: true,
      });
      expect(res.items[1]).toMatchObject({ id: 'a2', cancellable: false });
    });

    it('devuelve la misma forma para teléfono inexistente o sin turnos', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));

      appointments.findUpcomingByPhone.mockResolvedValue([]);
      const empty = await service.listUpcoming('123');
      const missing = await service.listUpcoming('999');

      expect(empty).toEqual(missing);
      expect(Object.keys(empty)).toEqual(['items']);
      expect(empty.items).toEqual([]);
    });

    it('solo expone los campos necesarios de cada turno', async () => {
      appointments.findUpcomingByPhone.mockResolvedValue([
        {
          id: 'a1',
          startsAt: new Date('2026-08-01T20:00:00Z'),
          endsAt: new Date('2026-08-01T20:30:00Z'),
          status: 'CONFIRMED',
          employee: { name: 'Nito', email: 'nito@mail.com' },
          customer: { phone: '123' },
          notes: 'secreto',
        },
      ]);

      const res = await service.listUpcoming('123');

      expect(Object.keys(res.items[0]!)).toEqual([
        'id',
        'startsAt',
        'endsAt',
        'status',
        'employeeName',
        'cancellable',
      ]);
    });
  });

  describe('cancel', () => {
    afterEach(() => vi.useRealTimers());

    it('404 genérico si no existe o el teléfono no coincide', async () => {
      appointments.findByIdAndPhone.mockResolvedValue(null);

      await expect(service.cancel('a1', '123')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.cancel('a1', '999')).rejects.toThrow(
        'Appointment not found',
      );
    });

    it('400 si el estado no es cancelable', async () => {
      appointments.findByIdAndPhone.mockResolvedValue({
        status: 'COMPLETED',
        startsAt: new Date('2026-12-01T10:00:00Z'),
      });

      await expect(service.cancel('a1', '123')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('400 si falta menos que el cutoff', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));

      appointments.findByIdAndPhone.mockResolvedValue({
        status: 'CONFIRMED',
        startsAt: new Date('2026-08-01T13:00:00Z'),
      });

      await expect(service.cancel('a1', '123')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('cancela correctamente y normaliza el teléfono', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));

      appointments.findByIdAndPhone.mockResolvedValue({
        status: 'CONFIRMED',
        startsAt: new Date('2026-08-01T20:00:00Z'),
      });
      appointments.cancelAppointment.mockResolvedValue({
        id: 'a1',
        status: 'CANCELLED',
      });

      await expect(service.cancel('a1', ' 123 ')).resolves.toEqual({
        id: 'a1',
        status: 'CANCELLED',
      });
      expect(appointments.findByIdAndPhone).toHaveBeenCalledWith('a1', '123');
      expect(appointments.cancelAppointment).toHaveBeenCalledWith('a1');
    });
  });
});
