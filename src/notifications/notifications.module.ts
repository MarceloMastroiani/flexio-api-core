import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { MailService } from './mail.service';
import { NotificationsCron } from './notifications.cron';

@Module({
  providers: [NotificationsService, MailService, NotificationsCron],
  exports: [NotificationsService],
})
export class NotificationsModule {}
