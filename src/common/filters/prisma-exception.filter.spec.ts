import {
  ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaExceptionFilter } from './prisma-exception.filter';

function hostWithResponse() {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('PrismaExceptionFilter', () => {
  let filter: PrismaExceptionFilter;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    filter = new PrismaExceptionFilter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mapea P2002 a 409', () => {
    const { host, status, json } = hostWithResponse();

    filter.catch({ code: 'P2002' }, host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      message: 'A record with the same unique value already exists',
    });
  });

  it('mapea P2025 a 404', () => {
    const { host, status, json } = hostWithResponse();

    filter.catch({ code: 'P2025' }, host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      message: 'Resource not found',
    });
  });

  it('mapea P2003 a 409', () => {
    const { host, status, json } = hostWithResponse();

    filter.catch({ code: 'P2003' }, host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      message: 'The operation violates a foreign key constraint',
    });
  });

  it('detecta códigos anidados en meta/cause', () => {
    const { host, status } = hostWithResponse();

    filter.catch({ code: 'P2010', meta: { cause: { code: 'P2002' } } }, host);

    expect(status).toHaveBeenCalledWith(409);
  });

  it('ante un error desconocido responde 500 sin filtrar detalles internos', () => {
    const { host, status, json } = hostWithResponse();

    filter.catch(new Error('password=secreto db detail'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(JSON.stringify(json.mock.calls)).not.toContain('secreto');
  });

  it('deja pasar HttpException con su status y mensaje', () => {
    const { host, status, json } = hostWithResponse();

    filter.catch(new BadRequestException('Dato inválido'), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 400, message: 'Dato inválido' }),
    );
  });

  it('deja pasar NotFoundException', () => {
    const { host, status } = hostWithResponse();

    filter.catch(new NotFoundException('Appointment not found'), host);

    expect(status).toHaveBeenCalledWith(404);
  });
});
