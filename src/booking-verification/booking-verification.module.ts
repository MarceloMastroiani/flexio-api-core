import { Module } from '@nestjs/common';
import { BookingVerificationService } from './booking-verification.service';
import { BookingVerificationRepository } from './booking-verification.repository';
import { BookingVerificationCron } from './booking-verification.cron';

@Module({
  providers: [
    BookingVerificationService,
    BookingVerificationRepository,
    BookingVerificationCron,
  ],
  exports: [BookingVerificationService],
})
export class BookingVerificationModule {}
