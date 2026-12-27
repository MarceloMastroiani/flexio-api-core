import type { FeatureKey } from './feature-keys';

export const FEATURE_ENTITLEMENT_PROVIDER = Symbol(
  'FEATURE_ENTITLEMENT_PROVIDER',
);

export interface FeatureEntitlementProvider {
  isLicensed(key: FeatureKey): boolean | Promise<boolean>;
  listLicensed(): ReadonlySet<FeatureKey> | Promise<ReadonlySet<FeatureKey>>;
}
