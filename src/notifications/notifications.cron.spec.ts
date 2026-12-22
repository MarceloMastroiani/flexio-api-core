import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsCron } from './notifications.cron';
import type { PrismaService } from '../common/prisma/prisma.service';
import type { NotificationsService } from './notifications.service';

describe('NotificationsCron', () => {
  let cron: NotificationsCron;

  const prisma = {
    appointment: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
  };
  const notifications = { sendReminder: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    cron = new NotificationsCron(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('está programado cada hora con @Cron', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      NotificationsCron.prototype,
      'handleCron',
    ) as { value?: object } | undefined;
    const options = Reflect.getMetadata(
      'SCHEDULE_CRON_OPTIONS',
      descriptor?.value ?? {},
    ) as { cronTime?: string } | undefined;

    expect(options?.cronTime).toBe(CronExpression.EVERY_HOUR);
  });

  it('busca los turnos de mañana en la zona horaria local', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 2026-08-01 23:30 local (UTC-3) => mañana local es 2026-08-02
    vi.setSystemTime(new Date('2026-08-02T02:30:00.000Z'));
    prisma.appointment.findMany.mockResolvedValue([]);

    await cron.handleCron();

    expect(prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ['PENDING', 'CONFIRMED'] },
          reminderSentAt: null,
          startsAt: {
            gte: new Date('2026-08-02T03:00:00.000Z'),
            lt: new Date('2026-08-03T03:00:00.000Z'),
          },
        },
      }),
    );
  });

  it('marca reminderSentAt cuando el recordatorio se envía', async () => {
    prisma.appointment.findMany.mockResolvedValue([{ id: 'a1' }]);
    notifications.sendReminder.mockResolvedValue(undefined);
    prisma.appointment.update.mockResolvedValue({});

    await cron.handleCron();

    expect(notifications.sendReminder).toHaveBeenCalledWith('a1');
    expect(prisma.appointment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'a1' },
      }),
    );
    const updateArg = prisma.appointment.update.mock.calls[0]?.[0] as {
      data: { reminderSentAt: Date };
    };
    expect(updateArg.data.reminderSentAt).toBeInstanceOf(Date);
  });

  it('no marca reminderSentAt si el envío falla', async () => {
    prisma.appointment.findMany.mockResolvedValue([{ id: 'a1' }]);
    notifications.sendReminder.mockRejectedValue(new Error('mail failed'));

    await cron.handleCron();

    expect(prisma.appointment.update).not.toHaveBeenCalled();
  });
});
