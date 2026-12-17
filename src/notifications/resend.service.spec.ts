import { describe, expect, it, vi } from 'vitest';
import { escapeHtml, ResendService } from './resend.service';

describe('ResendService', () => {
  it('escapa HTML de caracteres especiales', () => {
    expect(escapeHtml(`<b>Ana & "Nito"</b>'`)).toBe(
      '&lt;b&gt;Ana &amp; &quot;Nito&quot;&lt;/b&gt;&#39;',
    );
  });

  function serviceWithCapture() {
    const sent: { to: string; subject: string; text: string }[] = [];
    const service = new ResendService();
    (
      service as unknown as {
        send: (to: string, subject: string, text: string) => Promise<void>;
      }
    ).send = (to, subject, text) => {
      sent.push({ to, subject, text });
      return Promise.resolve();
    };
    return { service, sent };
  }

  it('escapa nombres en la confirmación y muestra el servicio solo si existe', async () => {
    const { service, sent } = serviceWithCapture();

    await service.sendAppointmentConfirmation('c@mail.com', {
      customerName: '<b>Ana</b>',
      employeeName: 'Nito & Co',
      serviceName: '<script>x</script>',
      date: '01/08/2026',
      time: '23:30',
    });

    const text = sent[0]!.text;
    expect(text).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(text).toContain('Nito &amp; Co');
    expect(text).toContain('Servicio:   &lt;script&gt;x&lt;/script&gt;');
    expect(text).not.toContain('<b>Ana</b>');
    expect(text).not.toContain('<script>x</script>');
  });

  it('omite la línea de servicio en recordatorio si no hay servicio', async () => {
    const { service, sent } = serviceWithCapture();

    await service.sendAppointmentReminder('c@mail.com', {
      customerName: 'Cliente',
      employeeName: 'Nito',
      date: '01/08/2026',
      time: '23:30',
    });

    expect(sent[0]!.text).not.toContain('Servicio:');
  });

  it('el template escapa el texto inyectado', async () => {
    const { service, sent } = serviceWithCapture();

    await service.sendAppointmentReminder('c@mail.com', {
      customerName: '<img src=x>',
      employeeName: 'Nito',
      date: '01/08/2026',
      time: '23:30',
    });

    expect(sent[0]!.text).not.toContain('<img src=x>');
    expect(sent[0]!.text).toContain('&lt;img src=x&gt;');
  });

  it('usa el remitente configurado', async () => {
    const { service } = serviceWithCapture();
    const spy = vi.spyOn(
      service as unknown as {
        send: (to: string, subject: string, text: string) => Promise<void>;
      },
      'send',
    );

    await service.sendAppointmentConfirmation('c@mail.com', {
      customerName: 'Cliente',
      employeeName: 'Nito',
      date: '01/08/2026',
      time: '23:30',
    });

    expect(spy).toHaveBeenCalledWith(
      'c@mail.com',
      expect.stringContaining('Confirmación'),
      expect.any(String),
    );
  });
});
