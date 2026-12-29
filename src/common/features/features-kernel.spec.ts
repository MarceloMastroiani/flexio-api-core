import {
  ExecutionContext,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { EnvFeatureEntitlementProvider } from './env-feature-entitlement.provider';
import { parseLicensedFeatures } from './feature-keys';
import type { FeatureEntitlementProvider } from './feature-entitlement.provider';
import { FeatureGuard } from './feature.guard';
import { FeatureService } from './feature.service';
import { FeaturesController } from './features.controller';
import type { FeatureDescriptor } from './feature.types';
import { envs } from '../configs/envs';

function descriptor(
  overrides: Partial<FeatureDescriptor> = {},
): FeatureDescriptor {
  return {
    key: 'demo',
    name: 'Demo',
    module: class DemoModule {},
    isOperationallyEnabled: () => true,
    ...overrides,
  };
}

function entitlements(licensed: string[]): FeatureEntitlementProvider {
  const set = new Set(licensed);
  return {
    isLicensed: (key) => set.has(key),
    listLicensed: () => set,
  };
}

describe('parseLicensedFeatures', () => {
  it('normaliza CSV con espacios, mayúsculas y duplicados', () => {
    expect(parseLicensedFeatures(' AI_CHAT , otra_feature,ai_chat ,')).toEqual([
      'ai_chat',
      'otra_feature',
    ]);
  });

  it('devuelve vacío para valores nulos o vacíos', () => {
    expect(parseLicensedFeatures(undefined)).toEqual([]);
    expect(parseLicensedFeatures('')).toEqual([]);
  });
});

describe('FeatureService', () => {
  it('disponible solo si está registrada, licenciada y encendida', async () => {
    const service = new FeatureService([descriptor()], entitlements(['demo']));
    expect(await service.getStatus('demo')).toBe('available');
    expect(await service.isAvailable('demo')).toBe(true);
    expect(await service.listAvailable()).toEqual([
      { key: 'demo', name: 'Demo' },
    ]);
  });

  it('reporta not_registered, not_licensed y disabled', async () => {
    const service = new FeatureService(
      [
        descriptor({ key: 'apagada', isOperationallyEnabled: () => false }),
        descriptor({
          key: 'licenciada_sin_flag',
          isOperationallyEnabled: () => false,
        }),
      ],
      entitlements(['licenciada_sin_flag']),
    );
    expect(await service.getStatus('inexistente')).toBe('not_registered');
    expect(await service.getStatus('apagada')).toBe('not_licensed');
    expect(await service.getStatus('licenciada_sin_flag')).toBe('disabled');
    expect(await service.listAvailable()).toEqual([]);
  });
});

describe('FeatureGuard', () => {
  function context(): ExecutionContext {
    return {
      getHandler: () => () => undefined,
      getClass: () => class Test {},
    } as unknown as ExecutionContext;
  }

  it('permite rutas sin metadata de feature', async () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(undefined) };
    const guard = new FeatureGuard(
      reflector as unknown as Reflector,
      { getStatus: vi.fn() } as unknown as FeatureService,
    );
    await expect(guard.canActivate(context())).resolves.toBe(true);
  });

  it('permite features disponibles y bloquea con 503/404', async () => {
    const getStatus = vi.fn();
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue('demo') };
    const guard = new FeatureGuard(
      reflector as unknown as Reflector,
      { getStatus } as unknown as FeatureService,
    );

    getStatus.mockResolvedValueOnce('available');
    await expect(guard.canActivate(context())).resolves.toBe(true);

    getStatus.mockResolvedValueOnce('disabled');
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    getStatus.mockResolvedValueOnce('not_licensed');
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('FeaturesController y provider de entorno', () => {
  it('lista solo features disponibles para el usuario autenticado', async () => {
    const listAvailable = vi
      .fn()
      .mockResolvedValue([{ key: 'ai_chat', name: 'Chat con IA' }]);
    const controller = new FeaturesController({
      listAvailable,
    } as unknown as FeatureService);
    await expect(controller.list()).resolves.toEqual({
      features: [{ key: 'ai_chat', name: 'Chat con IA' }],
    });
  });

  it('EnvFeatureEntitlementProvider refleja las features licenciadas del entorno', () => {
    const provider = new EnvFeatureEntitlementProvider();
    expect(provider.listLicensed()).toEqual(new Set(envs.featuresLicensed));
    expect(provider.isLicensed('ai_chat')).toBe(
      envs.featuresLicensed.includes('ai_chat'),
    );
  });
});
