import { Injectable } from '@nestjs/common';
import { BookingVerification } from '../../generated/prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { hasPrismaErrorCode } from '../common/prisma/prisma-error.util';

export interface CreatePendingVerificationData {
  tokenHash: string;
  name: string;
  phone: string;
  email: string;
  notes?: string | undefined;
  startsAt: Date;
  endsAt: Date;
  expiresAt: Date;
  employeeId: string;
}

@Injectable()
export class BookingVerificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Elimina las verificaciones vencidas del empleado y crea la nueva dentro de
   * la misma transacción: la exclusion constraint cubre todas las filas, por lo
   * que las vencidas deben desaparecer antes de insertar.
   */
  async createPending(
    data: CreatePendingVerificationData,
    now: Date,
  ): Promise<BookingVerification> {
    return this.prisma.$transaction(async (tx) => {
      await tx.bookingVerification.deleteMany({
        where: {
          employeeId: data.employeeId,
          expiresAt: { lte: now },
        },
      });

      return tx.bookingVerification.create({
        data: {
          tokenHash: data.tokenHash,
          name: data.name,
          phone: data.phone,
          email: data.email,
          notes: data.notes ?? null,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          expiresAt: data.expiresAt,
          employeeId: data.employeeId,
        },
      });
    });
  }

  async findActiveBusyRanges(
    employeeId: string,
    dayStart: Date,
    dayEnd: Date,
    now: Date,
  ): Promise<{ startsAt: Date; endsAt: Date }[]> {
    return this.prisma.bookingVerification.findMany({
      where: {
        employeeId,
        expiresAt: { gt: now },
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
      },
      select: { startsAt: true, endsAt: true },
    });
  }

  async hasActiveOverlap(
    employeeId: string,
    startsAt: Date,
    endsAt: Date,
    now: Date,
  ): Promise<boolean> {
    const conflict = await this.prisma.bookingVerification.findFirst({
      where: {
        employeeId,
        expiresAt: { gt: now },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { id: true },
    });

    return conflict !== null;
  }

  countActiveAppointmentsForContact(
    email: string,
    phone: string,
    now: Date,
  ): Promise<number> {
    return this.prisma.appointment.count({
      where: {
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { gte: now },
        OR: [
          { customer: { phone } },
          { customer: { email: { equals: email, mode: 'insensitive' } } },
        ],
      },
    });
  }

  countActiveVerificationsForContact(
    email: string,
    phone: string,
    now: Date,
  ): Promise<number> {
    return this.prisma.bookingVerification.count({
      where: {
        expiresAt: { gt: now },
        startsAt: { gte: now },
        OR: [{ phone }, { email: { equals: email, mode: 'insensitive' } }],
      },
    });
  }

  async findLatestCreatedAtForContact(
    email: string,
    phone: string,
  ): Promise<Date | null> {
    const latest = await this.prisma.bookingVerification.findFirst({
      where: {
        OR: [{ phone }, { email: { equals: email, mode: 'insensitive' } }],
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    return latest?.createdAt ?? null;
  }

  async consumeByTokenHash(
    tokenHash: string,
  ): Promise<BookingVerification | null> {
    try {
      return await this.prisma.bookingVerification.delete({
        where: { tokenHash },
      });
    } catch (error) {
      if (hasPrismaErrorCode(error, 'P2025')) {
        return null;
      }
      throw error;
    }
  }

  async deleteById(id: string): Promise<void> {
    await this.prisma.bookingVerification.deleteMany({ where: { id } });
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.prisma.bookingVerification.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return result.count;
  }
}
