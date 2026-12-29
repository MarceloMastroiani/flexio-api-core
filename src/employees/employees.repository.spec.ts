import { describe, expect, it, vi } from 'vitest';
import { EmployeesRepository } from './employees.repository';
import type { PrismaService } from '../common/prisma/prisma.service';

describe('EmployeesRepository', () => {
  function setup(tx: Record<string, unknown>) {
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const repo = new EmployeesRepository(prisma as unknown as PrismaService);
    return repo;
  }

  describe('deleteEmployeeWithUser', () => {
    it('elimina empleado y usuario STAFF vinculado', async () => {
      const tx = {
        employee: {
          findUnique: vi.fn().mockResolvedValue({
            userId: 'u1',
            user: { id: 'u1', role: 'STAFF' },
          }),
          delete: vi.fn().mockResolvedValue({ id: 'e1', name: 'Nito' }),
        },
        user: { delete: vi.fn().mockResolvedValue({ id: 'u1' }) },
      };
      const repo = setup(tx);

      await expect(repo.deleteEmployeeWithUser('e1')).resolves.toEqual({
        status: 'deleted',
        employee: { id: 'e1', name: 'Nito' },
      });
      expect(tx.employee.delete).toHaveBeenCalledWith({ where: { id: 'e1' } });
      expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    });

    it('elimina solo el empleado si no tiene usuario', async () => {
      const tx = {
        employee: {
          findUnique: vi.fn().mockResolvedValue({ userId: null, user: null }),
          delete: vi.fn().mockResolvedValue({ id: 'e1' }),
        },
        user: { delete: vi.fn() },
      };
      const repo = setup(tx);

      await expect(repo.deleteEmployeeWithUser('e1')).resolves.toEqual({
        status: 'deleted',
        employee: { id: 'e1' },
      });
      expect(tx.user.delete).not.toHaveBeenCalled();
    });

    it('devuelve not_found si el empleado no existe', async () => {
      const tx = {
        employee: {
          findUnique: vi.fn().mockResolvedValue(null),
          delete: vi.fn(),
        },
        user: { delete: vi.fn() },
      };
      const repo = setup(tx);

      await expect(repo.deleteEmployeeWithUser('e1')).resolves.toEqual({
        status: 'not_found',
      });
      expect(tx.employee.delete).not.toHaveBeenCalled();
    });
  });

  describe('updateEmployee', () => {
    it('sincroniza el email del usuario vinculado', async () => {
      const tx = {
        employee: {
          findUnique: vi.fn().mockResolvedValue({ userId: 'u1' }),
          update: vi
            .fn()
            .mockResolvedValue({ id: 'e1', email: 'nuevo@mail.com' }),
        },
        user: { update: vi.fn().mockResolvedValue({ id: 'u1' }) },
      };
      const repo = setup(tx);

      await expect(
        repo.updateEmployee('e1', { email: 'nuevo@mail.com' }),
      ).resolves.toEqual({ id: 'e1', email: 'nuevo@mail.com' });
      expect(tx.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { email: 'nuevo@mail.com' },
      });
    });

    it('no toca el usuario si no se envía email', async () => {
      const tx = {
        employee: {
          findUnique: vi.fn().mockResolvedValue({ userId: 'u1' }),
          update: vi.fn().mockResolvedValue({ id: 'e1', name: 'Nito' }),
        },
        user: { update: vi.fn() },
      };
      const repo = setup(tx);

      await repo.updateEmployee('e1', { name: 'Nito' });
      expect(tx.user.update).not.toHaveBeenCalled();
    });
  });
});
