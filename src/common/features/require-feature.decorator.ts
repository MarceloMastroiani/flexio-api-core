import { SetMetadata } from '@nestjs/common';
import { FEATURE_KEY_METADATA } from './feature-keys';
import type { FeatureKey } from './feature-keys';

export const RequireFeature = (key: FeatureKey) =>
  SetMetadata(FEATURE_KEY_METADATA, key);
