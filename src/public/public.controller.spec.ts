import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';
import { CreatePublicAppointmentDto } from './dto/create-public-appointment.dto';

describe('PublicController', () => {
  let controller: PublicController;

  const publicService = {
    listEmployees: vi.fn(),
    createBooking: vi.fn(),
    verifyBooking: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      controllers: [PublicController],
      providers: [{ provide: PublicService, useValue: publicService }],
    }).compile();

    controller = moduleRef.get(PublicController);
  });

  it('lista empleados', async () => {
    publicService.listEmployees.mockResolvedValue([{ id: 'e1', name: 'Nito' }]);

    await expect(controller.listEmployees()).resolves.toEqual([
      { id: 'e1', name: 'Nito' },
    ]);
    expect(publicService.listEmployees).toHaveBeenCalledTimes(1);
  });

  it('solicita la reserva pública pasando la IP del cliente', async () => {
    const dto: CreatePublicAppointmentDto = {
      name: 'X',
      phone: '123',
      email: 'x@mail.com',
      employeeId: 'e1',
      startsAt: '2026-12-02T10:00:00.000Z',
    };
    publicService.createBooking.mockResolvedValue({
      message: 'Revisá tu email',
      expiresAt: '2026-12-02T10:15:00.000Z',
    });

    await expect(controller.createBooking(dto, '1.2.3.4')).resolves.toEqual({
      message: 'Revisá tu email',
      expiresAt: '2026-12-02T10:15:00.000Z',
    });
    expect(publicService.createBooking).toHaveBeenCalledWith(dto, '1.2.3.4');
  });

  it('verifica el token de la reserva', async () => {
    const dto = { token: 'a'.repeat(43) };
    publicService.verifyBooking.mockResolvedValue({ id: 'a1' });

    await expect(controller.verifyBooking(dto)).resolves.toEqual({ id: 'a1' });
    expect(publicService.verifyBooking).toHaveBeenCalledWith(dto);
  });

  it('aplica throttle estricto de 5/min a listUpcoming y cancel, y 10/min a crear/verificar', () => {
    const limitOf = (method: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(
        PublicController.prototype,
        method,
      ) as { value?: object } | undefined;
      return Reflect.getMetadata(
        'THROTTLER:LIMITdefault',
        descriptor?.value ?? {},
      ) as unknown;
    };

    expect(limitOf('listUpcoming')).toBe(5);
    expect(limitOf('cancel')).toBe(5);
    expect(limitOf('createBooking')).toBe(10);
    expect(limitOf('verifyBooking')).toBe(10);
  });

  it('responde 202 al solicitar y 200 al verificar', () => {
    const httpCodeOf = (method: string): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(
        PublicController.prototype,
        method,
      ) as { value?: object } | undefined;
      return Reflect.getMetadata(
        '__httpCode__',
        descriptor?.value ?? {},
      ) as unknown;
    };

    expect(httpCodeOf('createBooking')).toBe(HttpStatus.ACCEPTED);
    expect(httpCodeOf('verifyBooking')).toBe(HttpStatus.OK);
  });
});
