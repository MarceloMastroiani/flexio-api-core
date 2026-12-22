import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';
import { TurnstileService } from './turnstile.service';
import { EmployeesModule } from '../employees/employees.module';
import { CustomersModule } from '../customers/customers.module';
import { AppointmentsModule } from '../appointments/appointments.module';
import { BookingVerificationModule } from '../booking-verification/booking-verification.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    EmployeesModule,
    CustomersModule,
    AppointmentsModule,
    BookingVerificationModule,
    NotificationsModule,
  ],
  controllers: [PublicController],
  providers: [PublicService, TurnstileService],
})
export class PublicModule {}
