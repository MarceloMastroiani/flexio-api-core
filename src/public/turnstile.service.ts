import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { envs } from '../common/configs/envs';

const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_ERROR_MESSAGE =
  'No se pudo verificar que sos humano. Intentá nuevamente.';

@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);

  /**
   * Si TURNSTILE_SECRET_KEY está configurado, exige y valida el captchaToken.
   * Falla cerrado: cualquier error de red/respuesta inválida devuelve 400.
   */
  async assertValid(
    captchaToken: string | undefined,
    remoteIp?: string,
  ): Promise<void> {
    const secret = envs.turnstileSecretKey;
    if (!secret) {
      return;
    }

    if (!captchaToken || captchaToken.trim().length === 0) {
      throw new BadRequestException(TURNSTILE_ERROR_MESSAGE);
    }

    try {
      const body = new URLSearchParams({
        secret,
        response: captchaToken,
      });
      if (remoteIp) {
        body.set('remoteip', remoteIp);
      }

      const response = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error(`Turnstile HTTP ${response.status}`);
      }

      const result = (await response.json()) as { success?: boolean };
      if (result.success !== true) {
        throw new Error('Turnstile rejected the token');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Turnstile validation failed: ${message}`);
      throw new BadRequestException(TURNSTILE_ERROR_MESSAGE);
    }
  }
}
