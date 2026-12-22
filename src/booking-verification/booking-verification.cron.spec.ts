import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingVerificationCron } from './booking-verification.cron';
import type { BookingVerificationService } from './booking-verification.service';

describe('BookingVerificationCron', () => {
  let cron: BookingVerificationCron;
  const service = { cleanupExpired: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    cron = new BookingVerificationCron(
      service as unknown as BookingVerificationService,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('está programado cada hora con @Cron', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      BookingVerificationCron.prototype,
      'handleCron',
    ) as { value?: object } | undefined;
    const options = Reflect.getMetadata(
      'SCHEDULE_CRON_OPTIONS',
      descriptor?.value ?? {},
    ) as { cronTime?: string } | undefined;

    expect(options?.cronTime).toBe(CronExpression.EVERY_HOUR);
  });

  it('ejecuta la limpieza de vencidas', async () => {
    service.cleanupExpired.mockResolvedValue(2);

    await cron.handleCron();

    expect(service.cleanupExpired).toHaveBeenCalledTimes(1);
  });

  it('no propaga errores de limpieza', async () => {
    service.cleanupExpired.mockRejectedValue(new Error('db down'));

    await expect(cron.handleCron()).resolves.toBeUndefined();
  });
});
