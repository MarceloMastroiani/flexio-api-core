import { Inject, Injectable } from '@nestjs/common';
import { envs as appEnvs } from '../configs/envs';
import { FEATURE_ENTITLEMENT_PROVIDER } from './feature-entitlement.provider';
import type { FeatureEntitlementProvider } from './feature-entitlement.provider';
import type {
  FeatureDescriptor,
  FeatureMetadata,
  FeatureStatus,
} from './feature.types';
import type { FeatureKey } from './feature-keys';

export const FEATURE_DESCRIPTORS = Symbol('FEATURE_DESCRIPTORS');

@Injectable()
export class FeatureService {
  constructor(
    @Inject(FEATURE_DESCRIPTORS)
    private readonly descriptors: FeatureDescriptor[],
    @Inject(FEATURE_ENTITLEMENT_PROVIDER)
    private readonly entitlements: FeatureEntitlementProvider,
  ) {}

  private findDescriptor(key: FeatureKey): FeatureDescriptor | undefined {
    return this.descriptors.find((descriptor) => descriptor.key === key);
  }

  async getStatus(key: FeatureKey): Promise<FeatureStatus> {
    const descriptor = this.findDescriptor(key);
    if (!descriptor) return 'not_registered';

    const licensed = await this.entitlements.isLicensed(key);
    if (!licensed) return 'not_licensed';

    if (!descriptor.isOperationallyEnabled(appEnvs)) return 'disabled';
    return 'available';
  }

  async isAvailable(key: FeatureKey): Promise<boolean> {
    return (await this.getStatus(key)) === 'available';
  }

  async listAvailable(): Promise<FeatureMetadata[]> {
    const available: FeatureMetadata[] = [];
    for (const descriptor of this.descriptors) {
      if (await this.isAvailable(descriptor.key)) {
        available.push({ key: descriptor.key, name: descriptor.name });
      }
    }
    return available;
  }
}
