import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { BookingVerification } from '../../generated/prisma/client';
import { envs } from '../common/configs/envs';
import { isOverlapError } from '../appointments/helpers/prisma-error.helper';
import { BookingVerificationRepository } from './booking-verification.repository';
import {
  INVALID_VERIFICATION_MESSAGE,
  VERIFICATION_TOKEN_BYTES,
} from './booking-verification.constants';

export function hashVerificationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function tooManyRequests(message: string): HttpException {
  return new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
}

@Injectable()
export class BookingVerificationService {
  constructor(private readonly repository: BookingVerificationRepository) {}

  /**
   * Valida límites de contacto y cooldown antes de crear una verificación.
   * Cuenta turnos activos + verificaciones pendientes activas por email/teléfono.
   */
  async assertContactCanRequest(
    contact: { email: string; phone: string },
    now: Date = new Date(),
  ): Promise<void> {
    const [appointmentsCount, verificationsCount, latestCreatedAt] =
      await Promise.all([
        this.repository.countActiveAppointmentsForContact(
          contact.email,
          contact.phone,
          now,
        ),
        this.repository.countActiveVerificationsForContact(
          contact.email,
          contact.phone,
          now,
        ),
        this.repository.findLatestCreatedAtForContact(
          contact.email,
          contact.phone,
        ),
      ]);

    if (
      appointmentsCount + verificationsCount >=
      envs.maxActiveBookingsPerContact
    ) {
      throw tooManyRequests(
        'Alcanzaste el límite de reservas activas. Intentá nuevamente más tarde.',
      );
    }

    if (
      latestCreatedAt &&
      envs.bookingVerificationCooldownSeconds > 0 &&
      now.getTime() - latestCreatedAt.getTime() <
        envs.bookingVerificationCooldownSeconds * 1000
    ) {
      throw tooManyRequests(
        'Esperá unos segundos antes de solicitar otro enlace de verificación.',
      );
    }
  }

  /**
   * Crea una reserva pública pendiente. El token se devuelve solo en memoria
   * (para enviarlo por email); en la base se persiste únicamente su hash SHA-256.
   */
  async createPending(
    input: {
      name: string;
      phone: string;
      email: string;
      notes?: string | undefined;
      employeeId: string;
      startsAt: Date;
      endsAt: Date;
    },
    now: Date = new Date(),
  ): Promise<{ verification: BookingVerification; token: string }> {
    const token = randomBytes(VERIFICATION_TOKEN_BYTES).toString('base64url');
    const tokenHash = hashVerificationToken(token);
    const expiresAt = new Date(
      now.getTime() + envs.bookingVerificationTtlMinutes * 60_000,
    );

    try {
      const verification = await this.repository.createPending(
        {
          tokenHash,
          name: input.name,
          phone: input.phone,
          email: input.email,
          notes: input.notes,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          expiresAt,
          employeeId: input.employeeId,
        },
        now,
      );

      return { verification, token };
    } catch (error) {
      if (isOverlapError(error)) {
        throw new ConflictException(
          'That time slot is already occupied for this employee',
        );
      }
      throw error;
    }
  }

  /**
   * Consume el token de forma atómica (delete por tokenHash). Si no existe,
   * venció o ya fue usado, devuelve el mismo 400 genérico. El token queda
   * consumido incluso si el turno no llega a crearse después.
   */
  async consumeToken(token: string): Promise<BookingVerification> {
    const tokenHash = hashVerificationToken(token);
    const verification = await this.repository.consumeByTokenHash(tokenHash);

    if (!verification || verification.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException(INVALID_VERIFICATION_MESSAGE);
    }

    return verification;
  }

  async deleteById(id: string): Promise<void> {
    await this.repository.deleteById(id);
  }

  async hasActiveOverlap(
    employeeId: string,
    startsAt: Date,
    endsAt: Date,
    now: Date = new Date(),
  ): Promise<boolean> {
    return this.repository.hasActiveOverlap(employeeId, startsAt, endsAt, now);
  }

  async findActiveBusyRanges(
    employeeId: string,
    dayStart: Date,
    dayEnd: Date,
    now: Date = new Date(),
  ): Promise<{ startsAt: Date; endsAt: Date }[]> {
    return this.repository.findActiveBusyRanges(
      employeeId,
      dayStart,
      dayEnd,
      now,
    );
  }

  async cleanupExpired(now: Date = new Date()): Promise<number> {
    return this.repository.deleteExpired(now);
  }
}
