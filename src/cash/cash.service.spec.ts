import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentMethod } from '../../generated/prisma/client';
import { CashService } from './cash.service';
import { CashRepository } from './cash.repository';

describe('CashService', () => {
  let service: CashService;

  const repo = {
    findAppointmentForPayment: vi.fn(),
    createPayment: vi.fn(),
    getPaymentsByDate: vi.fn(),
    getCashClose: vi.fn(),
    getAllPayments: vi.fn(),
    getPaymentById: vi.fn(),
    getPaymentsByAppointmentId: vi.fn(),
    updatePayment: vi.fn(),
    removePayment: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [CashService, { provide: CashRepository, useValue: repo }],
    }).compile();

    service = moduleRef.get(CashService);
  });

  const appointment = {
    id: 'a1',
    status: 'CONFIRMED',
    priceAtTime: '6500.50',
    payment: null,
  };

  describe('createPayments', () => {
    it('crea el pago con el monto explícito', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(appointment);
      repo.createPayment.mockResolvedValue({ id: 'p1' });

      await service.createPayments('a1', {
        amount: 7000,
        method: PaymentMethod.CASH,
        notes: 'seña',
      });

      expect(repo.createPayment).toHaveBeenCalledWith('a1', {
        amount: 7000,
        method: PaymentMethod.CASH,
        notes: 'seña',
      });
    });

    it('usa priceAtTime cuando falta amount', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(appointment);
      repo.createPayment.mockResolvedValue({ id: 'p1' });

      await service.createPayments('a1', { method: PaymentMethod.CARD });

      expect(repo.createPayment).toHaveBeenCalledWith('a1', {
        amount: 6500.5,
        method: PaymentMethod.CARD,
        notes: null,
      });
    });

    it('400 si falta amount y el turno no tiene precio', async () => {
      repo.findAppointmentForPayment.mockResolvedValue({
        ...appointment,
        priceAtTime: null,
      });

      await expect(
        service.createPayments('a1', { method: PaymentMethod.CASH }),
      ).rejects.toThrow(
        'amount is required when the appointment has no service',
      );
      expect(repo.createPayment).not.toHaveBeenCalled();
    });

    it('404 si el turno no existe', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(null);

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('400 si el turno está CANCELLED', async () => {
      repo.findAppointmentForPayment.mockResolvedValue({
        ...appointment,
        status: 'CANCELLED',
      });

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('409 si el turno ya tiene pago', async () => {
      repo.findAppointmentForPayment.mockResolvedValue({
        ...appointment,
        payment: { id: 'p-old' },
      });

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.createPayment).not.toHaveBeenCalled();
    });

    it('409 si la creación choca con el unique constraint P2002', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(appointment);
      repo.createPayment.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('409 si P2002 viene anidado en meta/cause', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(appointment);
      repo.createPayment.mockRejectedValue({
        code: 'P2010',
        meta: { driverAdapterError: { cause: { code: 'P2002' } } },
      });

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('propaga otros errores de creación', async () => {
      repo.findAppointmentForPayment.mockResolvedValue(appointment);
      repo.createPayment.mockRejectedValue(new Error('db down'));

      await expect(
        service.createPayments('a1', {
          amount: 100,
          method: PaymentMethod.CASH,
        }),
      ).rejects.toThrow('db down');
    });
  });

  describe('listados', () => {
    it('dailyPayments devuelve [] si no hay pagos', async () => {
      repo.getPaymentsByDate.mockResolvedValue([]);
      await expect(service.dailyPayments('2026-08-01')).resolves.toEqual([]);
    });

    it('findAllPayments devuelve [] si no hay pagos', async () => {
      repo.getAllPayments.mockResolvedValue([]);
      await expect(service.findAllPayments()).resolves.toEqual([]);
    });

    it('findByAppointmentId devuelve [] si no hay pagos', async () => {
      repo.getPaymentsByAppointmentId.mockResolvedValue([]);
      await expect(service.findByAppointmentId('a1')).resolves.toEqual([]);
    });

    it('getCashClose delega en el repositorio', async () => {
      repo.getCashClose.mockResolvedValue({ date: '2026-08-01' });
      await expect(service.getCashClose('2026-08-01')).resolves.toEqual({
        date: '2026-08-01',
      });
    });

    it('findById lanza 404 si no existe', async () => {
      repo.getPaymentById.mockResolvedValue(null);
      await expect(service.findById('p1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('findById devuelve el pago', async () => {
      repo.getPaymentById.mockResolvedValue({ id: 'p1' });
      await expect(service.findById('p1')).resolves.toEqual({ id: 'p1' });
    });
  });

  describe('updatePayment y removePayment', () => {
    it('404 al actualizar si no existe', async () => {
      repo.getPaymentById.mockResolvedValue(null);

      await expect(
        service.updatePayment('p1', { amount: 100 }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.updatePayment).not.toHaveBeenCalled();
    });

    it('404 al actualizar si Prisma devuelve P2025', async () => {
      repo.getPaymentById.mockResolvedValue({ id: 'p1' });
      repo.updatePayment.mockRejectedValue({ code: 'P2025' });

      await expect(
        service.updatePayment('p1', { amount: 100 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('actualiza un pago existente', async () => {
      repo.getPaymentById.mockResolvedValue({ id: 'p1' });
      repo.updatePayment.mockResolvedValue({ id: 'p1', amount: 100 });

      await expect(
        service.updatePayment('p1', { amount: 100 }),
      ).resolves.toEqual({ id: 'p1', amount: 100 });
    });

    it('404 al borrar si no existe', async () => {
      repo.getPaymentById.mockResolvedValue(null);

      await expect(service.removePayment('p1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.removePayment).not.toHaveBeenCalled();
    });

    it('404 al borrar si Prisma devuelve P2025', async () => {
      repo.getPaymentById.mockResolvedValue({ id: 'p1' });
      repo.removePayment.mockRejectedValue({ code: 'P2025' });

      await expect(service.removePayment('p1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('borra un pago existente', async () => {
      repo.getPaymentById.mockResolvedValue({ id: 'p1' });
      repo.removePayment.mockResolvedValue({ id: 'p1' });

      await expect(service.removePayment('p1')).resolves.toEqual({ id: 'p1' });
    });
  });
});
