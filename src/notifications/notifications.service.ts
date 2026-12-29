import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { MailService } from './mail.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { envs } from '../common/configs/envs';

interface BookingVerificationEmailParams {
  to: string;
  customerName: string;
  employeeName: string;
  startsAt: Date;
  token: string;
  expiresInMinutes: number;
}

function formatDateTime(startsAt: Date): { date: string; time: string } {
  const dateTime = DateTime.fromJSDate(startsAt, {
    zone: envs.businessTimezone,
  }).setLocale('es-AR');

  return {
    date: dateTime.toFormat('dd/MM/yyyy'),
    time: dateTime.toFormat('HH:mm'),
  };
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  private async loadAppointmentForEmail(appointmentId: string) {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        customer: true,
        employee: true,
        service: true,
      },
    });

    if (!appointment || !appointment.customer.email) {
      throw new Error('Appointment not found');
    }

    return {
      email: appointment.customer.email,
      data: {
        customerName: appointment.customer.name,
        ...(appointment.service
          ? { serviceName: appointment.service.name }
          : {}),
        employeeName: appointment.employee.name,
        ...formatDateTime(appointment.startsAt),
      },
    };
  }

  // Envia una confirmación de cita al cliente
  async sendConfirmation(appointmentId: string): Promise<void> {
    const { email, data } = await this.loadAppointmentForEmail(appointmentId);
    await this.mail.sendAppointmentConfirmation(email, data);
  }

  // Envia un recordatorio de cita al cliente
  async sendReminder(appointmentId: string): Promise<void> {
    const { email, data } = await this.loadAppointmentForEmail(appointmentId);
    await this.mail.sendAppointmentReminder(email, data);
  }

  // Envia el enlace de verificación de una reserva pública (aún no confirmada)
  async sendBookingVerification(
    params: BookingVerificationEmailParams,
  ): Promise<void> {
    const verifyUrl = new URL('/confirmar-turno', envs.frontendUrl);
    verifyUrl.searchParams.set('token', params.token);

    const { date, time } = formatDateTime(params.startsAt);

    await this.mail.sendBookingVerification(params.to, {
      customerName: params.customerName,
      employeeName: params.employeeName,
      date,
      time,
      verifyUrl: verifyUrl.toString(),
      expiresInMinutes: params.expiresInMinutes,
    });
  }
}
