import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BookingVerificationService,
  hashVerificationToken,
} from './booking-verification.service';
import type { BookingVerificationRepository } from './booking-verification.repository';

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

describe('BookingVerificationService', () => {
  let service: BookingVerificationService;

  const repo = {
    createPending: vi.fn(),
    findActiveBusyRanges: vi.fn(),
    hasActiveOverlap: vi.fn(),
    countActiveAppointmentsForContact: vi.fn(),
    countActiveVerificationsForContact: vi.fn(),
    findLatestCreatedAtForContact: vi.fn(),
    consumeByTokenHash: vi.fn(),
    deleteById: vi.fn(),
    deleteExpired: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    repo.countActiveAppointmentsForContact.mockResolvedValue(0);
    repo.countActiveVerificationsForContact.mockResolvedValue(0);
    repo.findLatestCreatedAtForContact.mockResolvedValue(null);
    service = new BookingVerificationService(
      repo as unknown as BookingVerificationRepository,
    );
  });

  describe('hashVerificationToken', () => {
    it('devuelve SHA-256 hex determinístico de 64 caracteres', () => {
      const hash = hashVerificationToken('token-de-prueba');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(hashVerificationToken('token-de-prueba')).toBe(hash);
      expect(hash).not.toBe('token-de-prueba');
    });
  });

  describe('createPending', () => {
    it('genera token base64url de 43 chars y persiste solo el hash', async () => {
      const now = new Date('2026-12-01T12:00:00.000Z');
      repo.createPending.mockImplementation((data) =>
        Promise.resolve({ id: 'v1', ...data }),
      );

      const { verification, token } = await service.createPending(
        {
          name: 'Ana',
          phone: '123',
          email: 'ana@mail.com',
          notes: 'nota',
          employeeId: 'e1',
          startsAt: new Date('2026-12-02T12:00:00.000Z'),
          endsAt: new Date('2026-12-02T12:30:00.000Z'),
        },
        now,
      );

      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(verification.id).toBe('v1');

      const callArg = repo.createPending.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(callArg.tokenHash).toBe(hashVerificationToken(token));
      expect(callArg.token).toBeUndefined();
      expect(callArg.expiresAt).toEqual(new Date(now.getTime() + 15 * 60_000));
      expect(callArg.notes).toBe('nota');
      expect(repo.createPending.mock.calls[0]?.[1]).toBe(now);
    });

    it('mapea la violación de exclusion constraint a 409', async () => {
      repo.createPending.mockRejectedValue({
        code: 'P2010',
        meta: { cause: { code: '23P01' } },
      });

      await expect(
        service.createPending({
          name: 'Ana',
          phone: '123',
          email: 'ana@mail.com',
          employeeId: 'e1',
          startsAt: new Date('2026-12-02T12:00:00.000Z'),
          endsAt: new Date('2026-12-02T12:30:00.000Z'),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('mapea el nombre de la constraint a 409', async () => {
      repo.createPending.mockRejectedValue(
        new Error(
          'violates exclusion constraint "no_overlapping_booking_verifications"',
        ),
      );

      await expect(
        service.createPending({
          name: 'Ana',
          phone: '123',
          email: 'ana@mail.com',
          employeeId: 'e1',
          startsAt: new Date('2026-12-02T12:00:00.000Z'),
          endsAt: new Date('2026-12-02T12:30:00.000Z'),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('assertContactCanRequest', () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const contact = { email: 'ana@mail.com', phone: '123' };

    it('permite cuando no supera el límite ni hay cooldown', async () => {
      repo.countActiveAppointmentsForContact.mockResolvedValue(1);
      repo.findLatestCreatedAtForContact.mockResolvedValue(
        new Date(now.getTime() - 61_000),
      );

      await expect(
        service.assertContactCanRequest(contact, now),
      ).resolves.toBeUndefined();
    });

    it('429 si turnos activos + verificaciones activas alcanzan el máximo', async () => {
      repo.countActiveAppointmentsForContact.mockResolvedValue(1);
      repo.countActiveVerificationsForContact.mockResolvedValue(1);

      await expectHttpStatus(
        service.assertContactCanRequest(contact, now),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });

    it('429 si la última solicitud está dentro del cooldown', async () => {
      repo.findLatestCreatedAtForContact.mockResolvedValue(
        new Date(now.getTime() - 30_000),
      );

      await expectHttpStatus(
        service.assertContactCanRequest(contact, now),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });
  });

  describe('consumeToken', () => {
    it('hashea el token y devuelve la verificación vigente', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:00:00.000Z'));
      const token = 'a'.repeat(43);
      const verification = {
        id: 'v1',
        expiresAt: new Date('2026-12-01T12:15:00.000Z'),
      };
      repo.consumeByTokenHash.mockResolvedValue(verification);

      await expect(service.consumeToken(token)).resolves.toBe(verification);
      expect(repo.consumeByTokenHash).toHaveBeenCalledWith(
        hashVerificationToken(token),
      );
    });

    it('400 genérico si el token no existe o ya fue usado', async () => {
      repo.consumeByTokenHash.mockResolvedValue(null);

      const promise = service.consumeToken('a'.repeat(43));
      await expect(promise).rejects.toBeInstanceOf(BadRequestException);
      await expectHttpStatus(
        service.consumeToken('a'.repeat(43)),
        HttpStatus.BAD_REQUEST,
        'Enlace inválido o vencido',
      );
    });

    it('400 genérico si el token está vencido (y ya fue borrado)', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:15:00.000Z'));
      repo.consumeByTokenHash.mockResolvedValue({
        id: 'v1',
        expiresAt: new Date('2026-12-01T12:15:00.000Z'),
      });

      await expectHttpStatus(
        service.consumeToken('a'.repeat(43)),
        HttpStatus.BAD_REQUEST,
        'Enlace inválido o vencido',
      );
    });
  });

  describe('delegaciones', () => {
    it('consulta solapamientos y rangos activos', async () => {
      const now = new Date('2026-12-01T12:00:00.000Z');
      repo.hasActiveOverlap.mockResolvedValue(true);
      repo.findActiveBusyRanges.mockResolvedValue([]);

      await expect(
        service.hasActiveOverlap('e1', new Date(1), new Date(2), now),
      ).resolves.toBe(true);
      await service.findActiveBusyRanges('e1', new Date(1), new Date(2), now);

      expect(repo.hasActiveOverlap).toHaveBeenCalledWith(
        'e1',
        new Date(1),
        new Date(2),
        now,
      );
      expect(repo.findActiveBusyRanges).toHaveBeenCalledWith(
        'e1',
        new Date(1),
        new Date(2),
        now,
      );
    });

    it('borra por id y limpia vencidas', async () => {
      const now = new Date('2026-12-01T12:00:00.000Z');
      repo.deleteExpired.mockResolvedValue(3);

      await service.deleteById('v1');
      await expect(service.cleanupExpired(now)).resolves.toBe(3);

      expect(repo.deleteById).toHaveBeenCalledWith('v1');
      expect(repo.deleteExpired).toHaveBeenCalledWith(now);
    });
  });
});
