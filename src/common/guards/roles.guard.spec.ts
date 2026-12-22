import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { RolesGuard } from './roles.guard';

function contextWithUser(
  user: { role?: string; mustChangePassword?: boolean } | undefined,
): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

function guardWithRoles(roles: string[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: () => roles,
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard (general)', () => {
  it('permite cualquiera de los roles requeridos', () => {
    const guard = guardWithRoles(['ADMIN', 'STAFF']);

    expect(guard.canActivate(contextWithUser({ role: 'ADMIN' }))).toBe(true);
    expect(guard.canActivate(contextWithUser({ role: 'STAFF' }))).toBe(true);
  });

  it('bloquea un rol no incluido', () => {
    const guard = guardWithRoles(['ADMIN']);

    expect(guard.canActivate(contextWithUser({ role: 'STAFF' }))).toBe(false);
  });

  it('bloquea si no hay usuario autenticado en el request', () => {
    const guard = guardWithRoles(['ADMIN']);

    expect(guard.canActivate(contextWithUser(undefined))).toBe(false);
  });

  it('deja pasar cualquier request si el endpoint no declara @Roles', () => {
    const guard = guardWithRoles(undefined);

    expect(guard.canActivate(contextWithUser({ role: 'STAFF' }))).toBe(true);
  });

  it('lanza 403 si el usuario debe cambiar la contraseña', () => {
    const guard = guardWithRoles(['ADMIN', 'STAFF']);

    expect(() =>
      guard.canActivate(
        contextWithUser({ role: 'STAFF', mustChangePassword: true }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('consulta metadata en handler y clase', () => {
    let args: unknown[] | undefined;
    const reflector = {
      getAllAndOverride: (...received: unknown[]) => {
        args = received;
        return ['ADMIN'];
      },
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    const handler = {};
    const cls = {};
    const context = {
      getHandler: () => handler,
      getClass: () => cls,
      switchToHttp: () => ({
        getRequest: () => ({ user: { role: 'ADMIN' } }),
      }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(context)).toBe(true);
    expect(args?.[1]).toEqual([handler, cls]);
  });
});
