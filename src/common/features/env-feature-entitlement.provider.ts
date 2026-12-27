import { Injectable } from '@nestjs/common';
import { envs } from '../configs/envs';
import type { FeatureEntitlementProvider } from './feature-entitlement.provider';
import type { FeatureKey } from './feature-keys';

/**
 * Implementación inicial de entitlements por entorno.
 * `FEATURES_LICENSED=ai_chat,otra_feature` define las features comerciales
 * habilitadas para esta instalación.
 */
@Injectable()
export class EnvFeatureEntitlementProvider implements FeatureEntitlementProvider {
  private readonly licensed: ReadonlySet<FeatureKey>;

  constructor() {
    this.licensed = new Set<FeatureKey>(envs.featuresLicensed);
  }

  isLicensed(key: FeatureKey): boolean {
    return this.licensed.has(key);
  }

  listLicensed(): ReadonlySet<FeatureKey> {
    return new Set(this.licensed);
  }
}
