import { BadRequestException, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TurnstileService } from './turnstile.service';
import { envs } from '../common/configs/envs';

describe('TurnstileService', () => {
  const originalSecret = envs.turnstileSecretKey;
  let service: TurnstileService;

  beforeEach(() => {
    service = new TurnstileService();
    envs.turnstileSecretKey = originalSecret;
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    envs.turnstileSecretKey = originalSecret;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('no hace nada si TURNSTILE_SECRET_KEY no está configurado', async () => {
    envs.turnstileSecretKey = undefined;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.assertValid(undefined, '1.2.3.4'),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exige captchaToken si está configurado', async () => {
    envs.turnstileSecretKey = 'secret';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.assertValid(undefined)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.assertValid('   ')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('valida contra Cloudflare incluyendo remoteip', async () => {
    envs.turnstileSecretKey = 'secret';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.assertValid('captcha-token', '1.2.3.4'),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }),
    );
    const init = fetchMock.mock.calls[0]?.[1] as { body: URLSearchParams };
    expect(init.body.get('secret')).toBe('secret');
    expect(init.body.get('response')).toBe('captcha-token');
    expect(init.body.get('remoteip')).toBe('1.2.3.4');
  });

  it('rechaza con 400 si Cloudflare no valida el token', async () => {
    envs.turnstileSecretKey = 'secret';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: false }),
      }),
    );

    await expect(service.assertValid('bad')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('falla cerrado si Cloudflare responde error HTTP o falla la red', async () => {
    envs.turnstileSecretKey = 'secret';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    );

    await expect(service.assertValid('token')).rejects.toBeInstanceOf(
      BadRequestException,
    );

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));

    await expect(service.assertValid('token')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
