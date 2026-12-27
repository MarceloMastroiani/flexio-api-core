import { DynamicModule, Module } from '@nestjs/common';
import { EnvFeatureEntitlementProvider } from './env-feature-entitlement.provider';
import { FEATURE_ENTITLEMENT_PROVIDER } from './feature-entitlement.provider';
import { FeatureGuard } from './feature.guard';
import { FeatureService, FEATURE_DESCRIPTORS } from './feature.service';
import type { FeatureDescriptor } from './feature.types';
import { FeaturesController } from './features.controller';

@Module({})
export class FeaturesCoreModule {
  static forRoot(descriptors: FeatureDescriptor[]): DynamicModule {
    return {
      global: true,
      module: FeaturesCoreModule,
      controllers: [FeaturesController],
      providers: [
        { provide: FEATURE_DESCRIPTORS, useValue: descriptors },
        {
          provide: FEATURE_ENTITLEMENT_PROVIDER,
          useClass: EnvFeatureEntitlementProvider,
        },
        FeatureService,
        FeatureGuard,
      ],
      exports: [FeatureService, FeatureGuard, FEATURE_ENTITLEMENT_PROVIDER],
    };
  }
}
