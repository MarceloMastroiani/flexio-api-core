import { HttpException, HttpStatus } from '@nestjs/common';

export interface AiChatRateLimitBody {
  statusCode: number;
  code: string;
  message: string;
  error: string;
  retryAfterSeconds: number;
}

/**
 * Crea un HttpException 429 con código propio y Retry-After lógico.
 * Se construye una HttpException estándar para que Nest la reconozca y
 * evitar subclases que el transformador SWC en modo loose no puede instanciar.
 */
export function createAiChatRateLimitException(
  code: string,
  message: string,
  retryAfterSeconds: number,
): HttpException {
  const body: AiChatRateLimitBody = {
    statusCode: HttpStatus.TOO_MANY_REQUESTS,
    code,
    message,
    error: 'Too Many Requests',
    retryAfterSeconds,
  };
  return new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
}

export function getAiChatRetryAfterSeconds(error: unknown): number | undefined {
  if (!(error instanceof HttpException)) return undefined;
  if (error.getStatus() !== 429) return undefined;
  const response = error.getResponse();
  if (
    response &&
    typeof response === 'object' &&
    'retryAfterSeconds' in response &&
    typeof (response as { retryAfterSeconds?: unknown }).retryAfterSeconds ===
      'number'
  ) {
    return (response as { retryAfterSeconds: number }).retryAfterSeconds;
  }
  return undefined;
}
