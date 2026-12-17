import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CashRepository } from './cash.repository';
import type { PrismaService } from '../common/prisma/prisma.service';
import { PaymentMethod, Prisma } from '../../generated/prisma/client';

describe('CashRepository', () => {
  function repoWith(findMany: ReturnType<typeof vi.fn>) {
    const prisma = { payment: { findMany } };
    return new CashRepository(prisma as unknown as PrismaService);
  }

  describe('getPaymentsByDate', () => {
    it('usa el día local del negocio convertido a UTC', async () => {
      const findMany = vi.fn().mockResolvedValue([]);
      const repo = repoWith(findMany);

      await repo.getPaymentsByDate('2026-08-01');

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            paidAt: {
              gte: new Date('2026-08-01T03:00:00.000Z'),
              lt: new Date('2026-08-02T03:00:00.000Z'),
            },
          },
        }),
      );
    });

    it('rechaza fechas inválidas', async () => {
      const repo = repoWith(vi.fn());
      await expect(repo.getPaymentsByDate('2026-02-31')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('getCashClose', () => {
    function payment(overrides: {
      id: string;
      amount: string;
      method: PaymentMethod;
      service: string | null;
      customer?: string | null;
    }) {
      return {
        id: overrides.id,
        amount: new Prisma.Decimal(overrides.amount),
        method: overrides.method,
        notes: null,
        paidAt: new Date('2026-08-01T15:00:00.000Z'),
        appointmentId: `a-${overrides.id}`,
        appointment: {
          id: `a-${overrides.id}`,
          service: overrides.service ? { name: overrides.service } : null,
          customer: overrides.customer ? { name: overrides.customer } : null,
        },
      };
    }

    it('resume el día con totales redondeados, métodos en 0 y topService', async () => {
      const findMany = vi.fn().mockResolvedValue([
        payment({
          id: 'p1',
          amount: '1000.10',
          method: PaymentMethod.CASH,
          service: 'Corte',
          customer: 'Ana',
        }),
        payment({
          id: 'p2',
          amount: '2000.20',
          method: PaymentMethod.CARD,
          service: 'Corte',
          customer: 'Beto',
        }),
        payment({
          id: 'p3',
          amount: '0.005',
          method: PaymentMethod.TRANSFER,
          service: null,
          customer: 'Carla',
        }),
      ]);
      const repo = repoWith(findMany);

      const result = await repo.getCashClose('2026-08-01');

      expect(result.date).toBe('2026-08-01');
      expect(result.total).toBe(3000.31);
      expect(result.paymentsCount).toBe(3);
      expect(result.byMethod).toEqual({
        CASH: 1000.1,
        TRANSFER: 0.01,
        CARD: 2000.2,
        MERCADOPAGO: 0,
      });
      expect(result.topService).toEqual({ name: 'Corte', count: 2 });
      expect(result.paymentsWithoutService).toBe(1);
      expect(result.payments).toEqual([
        {
          id: 'p1',
          amount: 1000.1,
          method: PaymentMethod.CASH,
          notes: null,
          paidAt: new Date('2026-08-01T15:00:00.000Z'),
          customer: 'Ana',
          service: 'Corte',
        },
        {
          id: 'p2',
          amount: 2000.2,
          method: PaymentMethod.CARD,
          notes: null,
          paidAt: new Date('2026-08-01T15:00:00.000Z'),
          customer: 'Beto',
          service: 'Corte',
        },
        {
          id: 'p3',
          amount: 0.01,
          method: PaymentMethod.TRANSFER,
          notes: null,
          paidAt: new Date('2026-08-01T15:00:00.000Z'),
          customer: 'Carla',
          service: null,
        },
      ]);
    });

    it('devuelve el resumen vacío con los 4 métodos en 0', async () => {
      const findMany = vi.fn().mockResolvedValue([]);
      const repo = repoWith(findMany);

      const result = await repo.getCashClose('2026-08-01');

      expect(result).toEqual({
        date: '2026-08-01',
        total: 0,
        paymentsCount: 0,
        byMethod: {
          CASH: 0,
          TRANSFER: 0,
          CARD: 0,
          MERCADOPAGO: 0,
        },
        topService: null,
        paymentsWithoutService: 0,
        payments: [],
      });
    });

    it('si todos los pagos son sin servicio, topService es null', async () => {
      const findMany = vi.fn().mockResolvedValue([
        payment({
          id: 'p1',
          amount: '500',
          method: PaymentMethod.CASH,
          service: null,
        }),
      ]);
      const repo = repoWith(findMany);

      const result = await repo.getCashClose('2026-08-01');

      expect(result.topService).toBeNull();
      expect(result.paymentsWithoutService).toBe(1);
    });
  });
});
