import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envs } from '../common/configs/envs';

const mocks = vi.hoisted(() => {
  const sendMail = vi.fn();
  const verify = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail, verify }));
  return { createTransport, sendMail, verify };
});

vi.mock('nodemailer', () => ({
  default: { createTransport: mocks.createTransport },
}));

import { escapeHtml, MailService } from './mail.service';

describe('MailService', () => {
  let service: MailService;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sendMail.mockResolvedValue({});
    mocks.verify.mockResolvedValue(true);
    service = new MailService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('escapa HTML de caracteres especiales', () => {
    expect(escapeHtml(`<b>Ana & "Nito"</b>'`)).toBe(
      '&lt;b&gt;Ana &amp; &quot;Nito&quot;&lt;/b&gt;&#39;',
    );
  });

  it('crea un único transporter con la configuración SMTP de envs', () => {
    expect(mocks.createTransport).toHaveBeenCalledTimes(1);
    expect(mocks.createTransport).toHaveBeenCalledWith({
      host: envs.smtpHost,
      port: envs.smtpPort,
      secure: envs.smtpSecure,
      auth: { user: envs.smtpUser, pass: envs.smtpPass },
    });
  });

  it('sendAppointmentConfirmation envía html escapado y text plano', async () => {
    await service.sendAppointmentConfirmation('c@mail.com', {
      customerName: '<b>Ana</b>',
      employeeName: 'Nito & Co',
      serviceName: '<script>x</script>',
      date: '01/08/2026',
      time: '23:30',
    });

    expect(mocks.sendMail).toHaveBeenCalledTimes(1);
    const sent = mocks.sendMail.mock.calls[0]?.[0] as {
      from: string;
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(sent.from).toBe(envs.mailFrom);
    expect(sent.to).toBe('c@mail.com');
    expect(sent.subject).toContain('Confirmación');
    expect(sent.html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(sent.html).toContain('Nito &amp; Co');
    expect(sent.html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(sent.html).not.toContain('<b>Ana</b>');
    expect(sent.html).not.toContain('<script>x</script>');

    expect(sent.text).toContain('Hola <b>Ana</b>');
    expect(sent.text).toContain('Nito & Co');
    expect(sent.text).toContain('Servicio: <script>x</script>');
  });

  it('sendAppointmentReminder omite la línea de servicio si no hay servicio', async () => {
    await service.sendAppointmentReminder('c@mail.com', {
      customerName: 'Cliente',
      employeeName: 'Nito',
      date: '01/08/2026',
      time: '23:30',
    });

    const sent = mocks.sendMail.mock.calls[0]?.[0] as {
      html: string;
      text: string;
    };
    expect(sent.html).not.toContain('Servicio:');
    expect(sent.text).not.toContain('Servicio:');
  });

  it('sendBookingVerification incluye botón seguro, link plano, vencimiento y notas', async () => {
    const verifyUrl =
      'https://front.local/confirmar-turno?token=abcDEF123_-&x=1';

    await service.sendBookingVerification('c@mail.com', {
      customerName: '<img src=x>',
      employeeName: 'Nito & Co',
      date: '02/12/2026',
      time: '09:00',
      verifyUrl,
      expiresInMinutes: 15,
    });

    const sent = mocks.sendMail.mock.calls[0]?.[0] as {
      html: string;
      text: string;
    };

    expect(sent.html).toContain('<table role="presentation"');
    expect(sent.html).toContain('bgcolor="#2563eb"');
    expect(sent.html).toContain('Confirmar turno');
    expect(sent.html).toContain('&lt;img src=x&gt;');
    expect(sent.html).not.toContain('<img src=x>');
    expect(sent.html).toContain('Nito &amp; Co');
    expect(sent.html).toContain(
      'https://front.local/confirmar-turno?token=abcDEF123_-&amp;x=1',
    );
    expect(sent.html).toContain('vence en 15 minutos');
    expect(sent.html).toContain('Si no pediste este turno');

    expect(sent.text).toContain('<img src=x>');
    expect(sent.text).toContain(verifyUrl);
    expect(sent.text).toContain('vence en 15 minutos');
    expect(sent.text).toContain('Si no pediste este turno');
  });

  it('onModuleInit llama verify y no falla si SMTP no está disponible', async () => {
    mocks.verify.mockRejectedValue(new Error('ECONNREFUSED'));
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(mocks.verify).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('SMTP verification failed'),
    );
  });

  it('propaga errores de sendMail', async () => {
    mocks.sendMail.mockRejectedValue(new Error('smtp down'));

    await expect(
      service.sendAppointmentConfirmation('c@mail.com', {
        customerName: 'Cliente',
        employeeName: 'Nito',
        date: '01/08/2026',
        time: '23:30',
      }),
    ).rejects.toThrow('smtp down');
  });
});
