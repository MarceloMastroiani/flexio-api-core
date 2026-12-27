import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './common/prisma/prisma.module';
import { CustomersModule } from './customers/customers.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ScheduleModule } from '@nestjs/schedule';
import { CashModule } from './cash/cash.module';
import { ReportsModule } from './reports/reports.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { ServicesModule } from './services/services.module';
import { EmployeesModule } from './employees/employees.module';
import { PublicModule } from './public/public.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerGuard } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { FeaturesCoreModule } from './common/features/features-core.module';
import { APP_FEATURES } from './app-features';
import { envs } from './common/configs/envs';

// Carga condicional de features opcionales según su flag operativo.
// Un add-on sin licencia puede estar cargado, pero FeatureGuard bloquea sus rutas.
const enabledFeatureModules = APP_FEATURES.filter((feature) =>
  feature.isOperationallyEnabled(envs),
).map((feature) => feature.module);

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 100,
        },
      ],
    }),
    AuthModule,
    PrismaModule,
    CustomersModule,
    NotificationsModule,
    CashModule,
    ReportsModule,
    AppointmentsModule,
    ServicesModule,
    EmployeesModule,
    PublicModule,
    FeaturesCoreModule.forRoot(APP_FEATURES),
    ...enabledFeatureModules,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: PrismaExceptionFilter,
    },
  ],
})
export class AppModule {}
