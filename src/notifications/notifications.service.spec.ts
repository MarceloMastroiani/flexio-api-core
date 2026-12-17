import { describe, expect, it, vi } from 'vitest';
import { NotificationsService } from './notifications.service';
import { envs } from '../common/configs/envs';
import type { PrismaService } from '../common/prisma/prisma.service';
import type { ResendService } from './resend.service';

describe('NotificationsService', () => {
  function setup(appointment: unknown) {
    const prisma = {
      appointment: { findUnique: vi.fn().mockResolvedValue(appointment) },
    };
    const resend = {
      sendAppointmentConfirmation: vi.fn().mockResolvedValue(undefined),
      sendAppointmentReminder: vi.fn().mockResolvedValue(undefined),
    };
    const service = new NotificationsService(
      prisma as unknown as PrismaService,
      resend as unknown as ResendService,
    );
    return { service, resend };
  }

  const startsAt = new Date('2026-08-02T02:30:00.000Z'); // 01/08 23:30 local (-03)

  it('formatea fecha y hora en la zona horaria del negocio', async () => {
    const { service, resend } = setup({
      customer: { email: 'c@mail.com', name: 'Cliente' },
      employee: { name: 'Nito' },
      service: { name: 'Corte' },
      startsAt,
    });

    await service.sendConfirmation('a1');

    expect(resend.sendAppointmentConfirmation).toHaveBeenCalledWith(
      'c@mail.com',
      {
        customerName: 'Cliente',
        serviceName: 'Corte',
        employeeName: 'Nito',
        date: startsAt.toLocaleDateString('es-AR', {
          timeZone: envs.businessTimezone,
        }),
        time: startsAt.toLocaleTimeString('es-AR', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: envs.businessTimezone,
        }),
      },
    );
  });

  it('omite el servicio si el turno no tiene servicio asignado', async () => {
    const { service, resend } = setup({
      customer: { email: 'c@mail.com', name: 'Cliente' },
      employee: { name: 'Nito' },
      service: null,
      startsAt,
    });

    await service.sendReminder('a1');

    const call = resend.sendAppointmentReminder.mock.calls[0]?.[1] as Record<
      string,
      unknown
    >;
    expect(call).not.toHaveProperty('serviceName');
  });

  it('falla si el turno no existe o no tiene email', async () => {
    const { service } = setup(null);
    await expect(service.sendConfirmation('a1')).rejects.toThrow(
      'Appointment not found',
    );
  });
});
