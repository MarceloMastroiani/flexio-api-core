// Leer documentación de nest sobre:
// CRON - https://docs.nestjs.com/techniques/task-scheduling#declarative-cron-jobs
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../common/prisma/prisma.service';
import { NotificationsService } from './notifications.service';
import { DateTime } from 'luxon';
import { envs } from '../common/configs/envs';

@Injectable()
export class NotificationsCron {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}
  private readonly logger = new Logger(NotificationsCron.name);

  // CRON - Se ejecuta cada hora para enviar recordatorios de turnos de mañana
  @Cron(CronExpression.EVERY_HOUR)
  async handleCron() {
    this.logger.log('Cron job executed');

    // "Mañana" en la zona horaria del negocio, como intervalo UTC semiabierto.
    const tomorrow = DateTime.now()
      .setZone(envs.businessTimezone)
      .plus({ days: 1 })
      .startOf('day');
    const startOfTomorrow = tomorrow.toUTC().toJSDate();
    const endOfTomorrow = tomorrow.plus({ days: 1 }).toUTC().toJSDate();

    const appointments = await this.prisma.appointment.findMany({
      where: {
        // Las reservas públicas entran como PENDING, por eso también se recuerdan.
        status: { in: ['PENDING', 'CONFIRMED'] },
        reminderSentAt: null,
        startsAt: {
          gte: startOfTomorrow,
          lt: endOfTomorrow,
        },
      },
      include: {
        customer: true,
        employee: true,
        service: true,
      },
    });

    for (const appointment of appointments) {
      try {
        await this.notificationsService.sendReminder(appointment.id);
        await this.prisma.appointment.update({
          where: { id: appointment.id },
          data: { reminderSentAt: new Date() },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Error enviando recordatorio para turno ${appointment.id}: ${message}`,
        );
        // No actualiza reminderSentAt → el próximo ciclo lo reintenta
      }
    }
  }
}
