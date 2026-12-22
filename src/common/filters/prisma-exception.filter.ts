import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { hasPrismaErrorCode } from '../prisma/prisma-error.util';

const UNIQUE_VIOLATION = 'P2002';
const RECORD_NOT_FOUND = 'P2025';
const FOREIGN_KEY_VIOLATION = 'P2003';

@Catch()
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      const body =
        typeof payload === 'string'
          ? { statusCode: status, message: payload }
          : payload;
      response.status(status).json(body);
      return;
    }

    const mapped = this.mapPrismaException(exception);
    if (mapped) {
      response.status(mapped.status).json({
        statusCode: mapped.status,
        message: mapped.message,
      });
      return;
    }

    // Los detalles internos solo se registran en el servidor, nunca en la respuesta.
    this.logger.error(
      `Unhandled exception: ${
        exception instanceof Error ? exception.message : String(exception)
      }`,
      exception instanceof Error ? exception.stack : undefined,
    );
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    });
  }

  private mapPrismaException(
    exception: unknown,
  ): { status: number; message: string } | null {
    if (hasPrismaErrorCode(exception, UNIQUE_VIOLATION)) {
      return {
        status: HttpStatus.CONFLICT,
        message: 'A record with the same unique value already exists',
      };
    }
    if (hasPrismaErrorCode(exception, RECORD_NOT_FOUND)) {
      return {
        status: HttpStatus.NOT_FOUND,
        message: 'Resource not found',
      };
    }
    if (hasPrismaErrorCode(exception, FOREIGN_KEY_VIOLATION)) {
      return {
        status: HttpStatus.CONFLICT,
        message: 'The operation violates a foreign key constraint',
      };
    }
    return null;
  }
}
