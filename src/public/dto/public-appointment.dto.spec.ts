import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreatePublicAppointmentDto } from './create-public-appointment.dto';
import { VerifyPublicAppointmentDto } from './verify-public-appointment.dto';

describe('DTOs públicos de reserva', () => {
  const baseCreate = {
    name: 'Ana',
    phone: '123',
    email: '  ANA@Mail.com ',
    employeeId: '00000000-0000-4000-8000-000000000001',
    startsAt: '2026-12-02T12:00:00.000Z',
  };

  it('exige email en CreatePublicAppointmentDto', async () => {
    const { email: _email, ...withoutEmail } = baseCreate;
    const dto = plainToInstance(CreatePublicAppointmentDto, withoutEmail);

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'email')).toBe(true);
  });

  it('normaliza email (trim + lowercase) y acepta honeypot/captcha opcionales', async () => {
    const dto = plainToInstance(CreatePublicAppointmentDto, {
      ...baseCreate,
      website: '',
      captchaToken: 'token',
    });

    expect(dto.email).toBe('ana@mail.com');
    await expect(validate(dto)).resolves.toEqual([]);
  });

  it('rechaza website demasiado largo', async () => {
    const dto = plainToInstance(CreatePublicAppointmentDto, {
      ...baseCreate,
      website: 'x'.repeat(201),
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'website')).toBe(true);
  });

  it('valida el formato del token de verificación con mensaje genérico', async () => {
    const valid = plainToInstance(VerifyPublicAppointmentDto, {
      token: 'a'.repeat(43),
    });
    await expect(validate(valid)).resolves.toEqual([]);

    const invalid = plainToInstance(VerifyPublicAppointmentDto, {
      token: 'corto',
    });
    const errors = await validate(invalid);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.constraints?.matches).toBe('Enlace inválido o vencido');
  });
});
