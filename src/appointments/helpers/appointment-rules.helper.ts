import { BadRequestException, ConflictException } from '@nestjs/common';
import type { AppointmentStatus } from '../../../generated/prisma/enums';
import { envs } from '../../common/configs/envs';
import { MAX_EXTRA_SLOTS } from '../appointments.constants';
import { isWithinWorkingHours, type WorkingHours } from './availability.helper';

const ALLOWED_STATUS_TRANSITIONS: Record<
  AppointmentStatus,
  AppointmentStatus[]
> = {
  PENDING: ['CONFIRMED', 'COMPLETED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** Valida que la duración sea un múltiplo entero de slots dentro del máximo. */
export function resolveDurationSlots(
  durationMinutes: number,
  slotMinutes: number,
): number {
  const slots = durationMinutes / slotMinutes;

  if (
    !Number.isInteger(durationMinutes) ||
    !Number.isInteger(slots) ||
    slots < 1 ||
    slots > 1 + MAX_EXTRA_SLOTS
  ) {
    throw new BadRequestException(
      `Duration must be a multiple of ${slotMinutes} minutes, between 1 and ${1 + MAX_EXTRA_SLOTS} slots`,
    );
  }

  return slots;
}

export function assertValidExtensionSlots(slots: number): void {
  if (!Number.isInteger(slots) || slots < 1 || slots > MAX_EXTRA_SLOTS) {
    throw new BadRequestException(
      `Slots must be an integer between 1 and ${MAX_EXTRA_SLOTS}`,
    );
  }
}

export function assertValidStatusTransition(
  from: AppointmentStatus,
  to: AppointmentStatus,
): void {
  const allowed = ALLOWED_STATUS_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ConflictException(
      `Invalid status transition from ${from} to ${to}`,
    );
  }
}

export function assertWithinWorkingHours(
  availability: WorkingHours,
  startsAt: Date,
  endsAt: Date,
): void {
  if (
    !isWithinWorkingHours(availability, startsAt, endsAt, envs.businessTimezone)
  ) {
    throw new BadRequestException(
      'Appointment is outside employee working hours',
    );
  }
}
