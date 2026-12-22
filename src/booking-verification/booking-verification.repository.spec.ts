import { describe, expect, it, vi } from 'vitest';
import { BookingVerificationRepository } from './booking-verification.repository';
import type { PrismaService } from '../common/prisma/prisma.service';

describe('BookingVerificationRepository', () => {
  function setup() {
    const tx = {
      bookingVerification: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn(),
      },
    };
    const bookingVerification = {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      delete: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      count: vi.fn().mockResolvedValue(0),
    };
    const appointment = { count: vi.fn().mockResolvedValue(0) };
    const prisma = {
      $transaction: vi.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      bookingVerification,
      appointment,
    };
    const repo = new BookingVerificationRepository(
      prisma as unknown as PrismaService,
    );
    return { repo, prisma, tx, bookingVerification, appointment };
  }

  it('createPending borra vencidas del empleado y crea en la misma transacción', async () => {
    const { repo, tx, prisma } = setup();
    const now = new Date('2026-12-01T12:00:00.000Z');
    tx.bookingVerification.create.mockResolvedValue({ id: 'v1' });

    await repo.createPending(
      {
        tokenHash: 'hash',
        name: 'Ana',
        phone: '123',
        email: 'ana@mail.com',
        employeeId: 'e1',
        startsAt: new Date('2026-12-02T12:00:00.000Z'),
        endsAt: new Date('2026-12-02T12:30:00.000Z'),
        expiresAt: new Date('2026-12-01T12:15:00.000Z'),
      },
      now,
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.bookingVerification.deleteMany).toHaveBeenCalledWith({
      where: { employeeId: 'e1', expiresAt: { lte: now } },
    });
    const createArgs = tx.bookingVerification.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(createArgs.data).toMatchObject({
      tokenHash: 'hash',
      employeeId: 'e1',
      notes: null,
    });
  });

  it('findActiveBusyRanges excluye vencidas y usa solapamiento real', async () => {
    const { repo, bookingVerification } = setup();
    const now = new Date('2026-12-01T12:00:00.000Z');
    const dayStart = new Date('2026-12-01T03:00:00.000Z');
    const dayEnd = new Date('2026-12-02T03:00:00.000Z');

    await repo.findActiveBusyRanges('e1', dayStart, dayEnd, now);

    expect(bookingVerification.findMany).toHaveBeenCalledWith({
      where: {
        employeeId: 'e1',
        expiresAt: { gt: now },
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
      },
      select: { startsAt: true, endsAt: true },
    });
  });

  it('hasActiveOverlap ignora vencidas', async () => {
    const { repo, bookingVerification } = setup();
    const now = new Date('2026-12-01T12:00:00.000Z');

    await expect(
      repo.hasActiveOverlap('e1', new Date(1), new Date(2), now),
    ).resolves.toBe(false);

    expect(bookingVerification.findFirst).toHaveBeenCalledWith({
      where: {
        employeeId: 'e1',
        expiresAt: { gt: now },
        startsAt: { lt: new Date(2) },
        endsAt: { gt: new Date(1) },
      },
      select: { id: true },
    });
  });

  it('consumeByTokenHash devuelve null ante P2025 y propaga otros errores', async () => {
    const { repo, bookingVerification } = setup();
    bookingVerification.delete.mockRejectedValueOnce({ code: 'P2025' });

    await expect(repo.consumeByTokenHash('hash')).resolves.toBeNull();

    bookingVerification.delete.mockRejectedValueOnce(new Error('boom'));
    await expect(repo.consumeByTokenHash('hash')).rejects.toThrow('boom');
  });

  it('consumeByTokenHash borra por hash', async () => {
    const { repo, bookingVerification } = setup();
    bookingVerification.delete.mockResolvedValue({ id: 'v1' });

    await expect(repo.consumeByTokenHash('hash')).resolves.toEqual({
      id: 'v1',
    });
    expect(bookingVerification.delete).toHaveBeenCalledWith({
      where: { tokenHash: 'hash' },
    });
  });

  it('cuenta turnos y verificaciones activas por contacto', async () => {
    const { repo, appointment, bookingVerification } = setup();
    const now = new Date('2026-12-01T12:00:00.000Z');

    await repo.countActiveAppointmentsForContact('ana@mail.com', '123', now);
    await repo.countActiveVerificationsForContact('ana@mail.com', '123', now);
    await repo.findLatestCreatedAtForContact('ana@mail.com', '123');

    expect(appointment.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { gte: now },
        OR: [
          { customer: { phone: '123' } },
          {
            customer: {
              email: { equals: 'ana@mail.com', mode: 'insensitive' },
            },
          },
        ],
      },
    });
    expect(bookingVerification.count).toHaveBeenCalledWith({
      where: {
        expiresAt: { gt: now },
        startsAt: { gte: now },
        OR: [
          { phone: '123' },
          { email: { equals: 'ana@mail.com', mode: 'insensitive' } },
        ],
      },
    });
    expect(bookingVerification.findFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { phone: '123' },
          { email: { equals: 'ana@mail.com', mode: 'insensitive' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
  });

  it('deleteExpired borra solo las vencidas', async () => {
    const { repo, bookingVerification } = setup();
    const now = new Date('2026-12-01T12:00:00.000Z');
    bookingVerification.deleteMany.mockResolvedValue({ count: 4 });

    await expect(repo.deleteExpired(now)).resolves.toBe(4);
    expect(bookingVerification.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: now } },
    });
  });
});
