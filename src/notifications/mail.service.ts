import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { envs } from '../common/configs/envs';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface EmailContent {
  html: string;
  text: string;
}

interface AppointmentEmailData {
  customerName: string;
  serviceName?: string;
  employeeName: string;
  date: string;
  time: string;
}

interface BookingVerificationEmailData {
  customerName: string;
  employeeName: string;
  date: string;
  time: string;
  verifyUrl: string;
  expiresInMinutes: number;
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: envs.smtpHost,
      port: envs.smtpPort,
      secure: envs.smtpSecure,
      auth: {
        user: envs.smtpUser,
        pass: envs.smtpPass,
      },
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.transporter.verify();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`SMTP verification failed: ${message}`);
    }
  }

  private renderTemplate(contentHtml: string): string {
    return `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="margin:0;padding:40px;background:#f4f6f9;font-family:Arial,Helvetica,sans-serif;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr><td align="center">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0"
              style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;
                     overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.08);">
              <tr>
                <td style="background:#2563eb;padding:30px;text-align:center;">
                  <h1 style="margin:0;color:white;font-size:28px;">Flexio</h1>
                  <p style="color:#dbeafe;margin-top:8px;font-size:15px;">Sistema de gestión</p>
                </td>
              </tr>
              <tr>
                <td style="padding:40px;">
                  <div style="color:#374151;font-size:16px;line-height:1.8;">
                    ${contentHtml}
                  </div>
                </td>
              </tr>
              <tr>
                <td style="background:#f9fafb;text-align:center;padding:24px;
                           color:#6b7280;font-size:13px;line-height:1.6;">
                  Este correo fue enviado automáticamente por <strong>Flexio</strong>.
                  <br><br>Por favor, no respondas este mensaje.
                </td>
              </tr>
            </table>
          </td></tr>
        </table>
      </body>
      </html>
    `;
  }

  private async send(
    to: string,
    subject: string,
    content: EmailContent,
  ): Promise<void> {
    await this.transporter.sendMail({
      from: envs.mailFrom,
      to,
      subject,
      html: this.renderTemplate(content.html),
      text: content.text,
    });
  }

  private buildAppointmentContent(
    data: AppointmentEmailData,
    intro: string,
    footer: string,
  ): EmailContent {
    const customerName = escapeHtml(data.customerName);
    const employeeName = escapeHtml(data.employeeName);
    const date = escapeHtml(data.date);
    const time = escapeHtml(data.time);
    const serviceHtml = data.serviceName
      ? `<p style="margin:4px 0;"><strong>Servicio:</strong> ${escapeHtml(data.serviceName)}</p>`
      : '';
    const serviceText = data.serviceName
      ? `Servicio: ${data.serviceName}\n`
      : '';

    const html = `
      <p style="margin:0 0 16px;">Hola ${customerName},</p>
      <p style="margin:0 0 16px;">${escapeHtml(intro)}</p>
      ${serviceHtml}
      <p style="margin:4px 0;"><strong>Profesional:</strong> ${employeeName}</p>
      <p style="margin:4px 0;"><strong>Fecha:</strong> ${date}</p>
      <p style="margin:4px 0;"><strong>Hora:</strong> ${time}</p>
      <p style="margin:16px 0 0;">${escapeHtml(footer)}</p>
    `;

    const text = `Hola ${data.customerName},

${intro}

${serviceText}Profesional: ${data.employeeName}
Fecha: ${data.date}
Hora: ${data.time}

${footer}`;

    return { html, text };
  }

  async sendAppointmentConfirmation(
    to: string,
    data: AppointmentEmailData,
  ): Promise<void> {
    const content = this.buildAppointmentContent(
      data,
      'Tu turno fue confirmado con éxito.',
      'Te esperamos.',
    );

    await this.send(to, 'Confirmación de tu turno — Flexio', content);
  }

  async sendAppointmentReminder(
    to: string,
    data: AppointmentEmailData,
  ): Promise<void> {
    const content = this.buildAppointmentContent(
      data,
      'Te recordamos que mañana tenés un turno agendado.',
      'Si necesitás cancelar, comunicate con el negocio.',
    );

    await this.send(to, 'Recordatorio: tu turno es mañana — Flexio', content);
  }

  async sendBookingVerification(
    to: string,
    data: BookingVerificationEmailData,
  ): Promise<void> {
    const customerName = escapeHtml(data.customerName);
    const employeeName = escapeHtml(data.employeeName);
    const date = escapeHtml(data.date);
    const time = escapeHtml(data.time);
    const verifyUrl = escapeHtml(data.verifyUrl);

    const html = `
      <p style="margin:0 0 16px;">Hola ${customerName},</p>
      <p style="margin:0 0 16px;">Recibimos una solicitud para reservar tu turno. Confirmala con el botón de abajo:</p>
      <p style="margin:4px 0;"><strong>Profesional:</strong> ${employeeName}</p>
      <p style="margin:4px 0;"><strong>Fecha:</strong> ${date}</p>
      <p style="margin:4px 0;"><strong>Hora:</strong> ${time}</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
        <tr>
          <td align="center" bgcolor="#2563eb" style="border-radius:8px;">
            <a href="${verifyUrl}" target="_blank" rel="noopener noreferrer"
               style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;
                      font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">
              Confirmar turno
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 16px;">Si el botón no funciona, copiá y pegá este enlace en tu navegador:<br>
        <a href="${verifyUrl}" style="color:#2563eb;word-break:break-all;">${verifyUrl}</a>
      </p>
      <p style="margin:0 0 8px;">Este enlace vence en ${data.expiresInMinutes} minutos.</p>
      <p style="margin:0;">Si no pediste este turno, ignorá este mensaje.</p>
    `;

    const text = `Hola ${data.customerName},

Recibimos una solicitud para reservar tu turno.

Profesional: ${data.employeeName}
Fecha: ${data.date}
Hora: ${data.time}

Confirmá tu reserva acá:
${data.verifyUrl}

Este enlace vence en ${data.expiresInMinutes} minutos.
Si no pediste este turno, ignorá este mensaje.`;

    await this.send(to, 'Confirmá tu turno — Flexio', { html, text });
  }
}
