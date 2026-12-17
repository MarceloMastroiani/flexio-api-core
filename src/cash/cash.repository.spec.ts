import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CashRepository } from './cash.repository';
import type { PrismaService } from '../common/prisma/prisma.service';

describe('CashRepository.getPaymentsByDate', () => {
  function repoWith(findMany: ReturnType<typeof vi.fn>) {
    const prisma = { payment: { findMany } };
    return new CashRepository(prisma as unknown as PrismaService);
  }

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
