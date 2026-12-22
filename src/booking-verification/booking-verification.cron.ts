import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingVerificationService } from './booking-verification.service';

@Injectable()
export class BookingVerificationCron {
  private readonly logger = new Logger(BookingVerificationCron.name);

  constructor(
    private readonly bookingVerificationService: BookingVerificationService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleCron(): Promise<void> {
    try {
      const deleted = await this.bookingVerificationService.cleanupExpired();
      if (deleted > 0) {
        this.logger.log(`Verificaciones vencidas eliminadas: ${deleted}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Error limpiando verificaciones vencidas: ${message}`);
    }
  }
}
