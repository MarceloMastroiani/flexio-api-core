import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { JwtStrategy } from './jwt.strategy';
import type { PrismaService } from '../../common/prisma/prisma.service';

function strategyWith(prisma: unknown): JwtStrategy {
  const strategy = Object.create(JwtStrategy.prototype) as JwtStrategy;
  (strategy as unknown as { prisma: PrismaService }).prisma =
    prisma as PrismaService;
  return strategy;
}

describe('JwtStrategy', () => {
  it('toma el rol y el email del usuario en la base, no del payload', async () => {
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'db@mail.com',
          role: 'ADMIN',
          mustChangePassword: true,
        }),
      },
    };
    const strategy = strategyWith(prisma);

    const result = await strategy.validate({
      sub: 'u1',
      email: 'token@mail.com',
      role: 'STAFF',
    });

    expect(result).toEqual({
      userId: 'u1',
      email: 'db@mail.com',
      role: 'ADMIN',
      mustChangePassword: true,
    });
  });

  it('rechaza tokens de usuarios que ya no existen', async () => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const strategy = strategyWith(prisma);

    await expect(
      strategy.validate({ sub: 'u1', email: 'x@mail.com', role: 'ADMIN' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
