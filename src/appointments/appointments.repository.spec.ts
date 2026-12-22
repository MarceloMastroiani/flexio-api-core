import { describe, expect, it, vi } from 'vitest';
import { AppointmentsRepository } from './appointments.repository';
import type { PrismaService } from '../common/prisma/prisma.service';

describe('AppointmentsRepository', () => {
  function repoWith(findMany: ReturnType<typeof vi.fn>) {
    const prisma = { appointment: { findMany } };
    return new AppointmentsRepository(prisma as unknown as PrismaService);
  }

  it('getBusyAppointments usa solapamiento real', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = repoWith(findMany);
    const dayStart = new Date('2026-08-01T03:00:00.000Z');
    const dayEnd = new Date('2026-08-02T03:00:00.000Z');

    await repo.getBusyAppointments('e1', dayStart, dayEnd);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        employeeId: 'e1',
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
      },
      select: { startsAt: true, endsAt: true },
    });
  });

  it('findToday usa el rango semiabierto recibido y el filtro de empleado', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = repoWith(findMany);
    const start = new Date('2026-08-01T03:00:00.000Z');
    const end = new Date('2026-08-02T03:00:00.000Z');

    await repo.findToday(start, end, 'e1');

    expect(findMany).toHaveBeenCalledWith({
      where: {
        startsAt: { gte: start, lt: end },
        employeeId: 'e1',
      },
      include: { service: true, customer: true, employee: true },
    });
  });
});
