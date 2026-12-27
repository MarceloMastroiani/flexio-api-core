import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FEATURE_KEY_METADATA } from './feature-keys';
import type { FeatureKey } from './feature-keys';
import { FeatureService } from './feature.service';

@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly features: FeatureService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredKey = this.reflector.getAllAndOverride<
      FeatureKey | undefined
    >(FEATURE_KEY_METADATA, [context.getHandler(), context.getClass()]);

    if (!requiredKey) return true;

    const status = await this.features.getStatus(requiredKey);
    if (status === 'available') return true;

    if (status === 'disabled') {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'FEATURE_DISABLED',
        message: 'La función no está habilitada en esta instalación.',
      });
    }

    throw new NotFoundException({
      statusCode: 404,
      code: 'FEATURE_NOT_LICENSED',
      message: 'La función no está disponible.',
    });
  }
}
