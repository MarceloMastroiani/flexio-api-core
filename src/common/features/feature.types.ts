import type { Type } from '@nestjs/common';
import type { FeatureKey } from './feature-keys';

export type AppEnvs = typeof import('../configs/envs').envs;

export interface FeatureDescriptor {
  key: FeatureKey;
  name: string;
  module: Type<unknown>;
  /** SKU/código comercial externo para facturación; no se usa para lógica interna. */
  billingSku?: string;
  /** Flag operativo de entorno (kill switch), evaluado al construir el grafo de módulos. */
  isOperationallyEnabled: (envs: AppEnvs) => boolean;
}

export type FeatureStatus =
  | 'available'
  | 'not_licensed'
  | 'disabled'
  | 'not_registered';

export interface FeatureMetadata {
  key: FeatureKey;
  name: string;
}
