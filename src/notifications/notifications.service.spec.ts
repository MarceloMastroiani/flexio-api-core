import { describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service';
import { envs } from '../common/configs/envs';
import type { PrismaService } from '../common/prisma/prisma.service';
import type { MailService } from './mail.service';

describe('NotificationsService', () => {
  function setup(appointment: unknown) {
    const prisma = {
      appointment: { findUnique: vi.fn().mockResolvedValue(appointment) },
    };
    const mail = {
      sendAppointmentConfirmation: vi.fn().mockResolvedValue(undefined),
      sendAppointmentReminder: vi.fn().mockResolvedValue(undefined),
      sendBookingVerification: vi.fn().mockResolvedValue(undefined),
    };
    const service = new NotificationsService(
      prisma as unknown as PrismaService,
      mail as unknown as MailService,
    );
    return { service, mail };
  }

  const startsAt = new Date('2026-08-02T02:30:00.000Z'); // 01/08 23:30 local (-03)

  it('formatea fecha y hora en la zona horaria del negocio con Luxon', async () => {
    const { service, mail } = setup({
      customer: { email: 'c@mail.com', name: 'Cliente' },
      employee: { name: 'Nito' },
      service: { name: 'Corte' },
      startsAt,
    });

    await service.sendConfirmation('a1');

    expect(mail.sendAppointmentConfirmation).toHaveBeenCalledWith(
      'c@mail.com',
      {
        customerName: 'Cliente',
        serviceName: 'Corte',
        employeeName: 'Nito',
        date: '01/08/2026',
        time: '23:30',
      },
    );
  });

  it('omite el servicio si el turno no tiene servicio asignado', async () => {
    const { service, mail } = setup({
      customer: { email: 'c@mail.com', name: 'Cliente' },
      employee: { name: 'Nito' },
      service: null,
      startsAt,
    });

    await service.sendReminder('a1');

    const call = mail.sendAppointmentReminder.mock.calls[0]?.[1] as Record<
      string,
      unknown
    >;
    expect(call).not.toHaveProperty('serviceName');
    expect(call.date).toBe('01/08/2026');
    expect(call.time).toBe('23:30');
  });

  it('falla si el turno no existe o no tiene email', async () => {
    const { service } = setup(null);
    await expect(service.sendConfirmation('a1')).rejects.toThrow(
      'Appointment not found',
    );
  });

  it('arma el enlace de verificación con FRONTEND_URL y el token', async () => {
    const { service, mail } = setup(null);
    const token = 'a'.repeat(43);

    await service.sendBookingVerification({
      to: 'cliente@mail.com',
      customerName: 'Cliente',
      employeeName: 'Nito',
      startsAt,
      token,
      expiresInMinutes: 15,
    });

    const expectedUrl = new URL('/confirmar-turno', envs.frontendUrl);
    expectedUrl.searchParams.set('token', token);

    expect(mail.sendBookingVerification).toHaveBeenCalledWith(
      'cliente@mail.com',
      {
        customerName: 'Cliente',
        employeeName: 'Nito',
        date: '01/08/2026',
        time: '23:30',
        verifyUrl: expectedUrl.toString(),
        expiresInMinutes: 15,
      },
    );
  });
});
