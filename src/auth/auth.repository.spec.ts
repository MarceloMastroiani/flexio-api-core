import { describe, expect, it, vi } from 'vitest';
import { AuthRepository } from './auth.repository';
import type { PrismaService } from '../common/prisma/prisma.service';

describe('AuthRepository.deleteAccount', () => {
  function setup(target: unknown) {
    const tx = {
      user: {
        findUnique: vi.fn().mockResolvedValue(target),
        count: vi.fn().mockResolvedValue(2),
        delete: vi.fn().mockResolvedValue({ id: 'u1' }),
      },
      employee: {
        delete: vi.fn().mockResolvedValue({ id: 'e1' }),
      },
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const repo = new AuthRepository(prisma as unknown as PrismaService);
    return { repo, tx };
  }

  it('devuelve not_found si el usuario no existe', async () => {
    const { repo, tx } = setup(null);

    await expect(repo.deleteAccount('u1')).resolves.toEqual({
      status: 'not_found',
    });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('elimina usuario y empleado STAFF en la misma transacción', async () => {
    const { repo, tx } = setup({
      id: 'u1',
      role: 'STAFF',
      employee: { id: 'e1' },
    });

    await expect(repo.deleteAccount('u1')).resolves.toEqual({
      status: 'deleted',
      id: 'u1',
    });
    expect(tx.employee.delete).toHaveBeenCalledWith({ where: { id: 'e1' } });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
  });

  it('no elimina al último ADMIN', async () => {
    const { repo, tx } = setup({
      id: 'u1',
      role: 'ADMIN',
      employee: null,
    });
    tx.user.count.mockResolvedValue(1);

    await expect(repo.deleteAccount('u1')).resolves.toEqual({
      status: 'last_admin',
    });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('no elimina un empleado vinculado a una cuenta no STAFF', async () => {
    const { repo, tx } = setup({
      id: 'u1',
      role: 'ADMIN',
      employee: { id: 'e1' },
    });

    await expect(repo.deleteAccount('u1')).resolves.toEqual({
      status: 'linked_non_staff',
    });
    expect(tx.employee.delete).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });
});
