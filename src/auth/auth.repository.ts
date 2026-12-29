import { Injectable } from '@nestjs/common';
import { CreateAuthDto } from './dto/create-auth.dto';

import { PrismaService } from '../common/prisma/prisma.service';
import { Prisma, User } from '../../generated/prisma/client';

import { hashPassword } from '../common/helpers/hash-password.helpers';

// Campos de usuario que se pueden exponer por API (nunca el hash de password).
const safeUserSelect = {
  id: true,
  email: true,
  role: true,
  mustChangePassword: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

type SafeUserRow = Prisma.UserGetPayload<{
  select: typeof safeUserSelect;
}>;

const profileUserSelect = {
  id: true,
  email: true,
  role: true,
  mustChangePassword: true,
  employee: { select: { id: true } },
} satisfies Prisma.UserSelect;

export type ProfileUserRow = Prisma.UserGetPayload<{
  select: typeof profileUserSelect;
}>;

export type DeleteUserAccountResult =
  | { status: 'deleted'; id: string }
  | { status: 'not_found' }
  | { status: 'last_admin' }
  | { status: 'linked_non_staff' };

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(createAuthDto: CreateAuthDto): Promise<SafeUserRow> {
    const { email, password, role } = createAuthDto;

    return this.prisma.user.create({
      data: {
        email,
        password: await hashPassword(password),
        role,
      },
      select: safeUserSelect,
    });
  }

  async findAll(): Promise<SafeUserRow[]> {
    return this.prisma.user.findMany({
      select: safeUserSelect,
      orderBy: { createdAt: 'asc' },
    });
  }

  async findOne(id: string): Promise<SafeUserRow | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: safeUserSelect,
    });
  }

  async findProfile(id: string): Promise<ProfileUserRow | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: profileUserSelect,
    });
  }

  /** Solo para validar la contraseña actual en el cambio de clave. */
  async findOneWithPassword(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { id },
    });
  }

  // Find a user by email (incluye el hash para el login)
  async findOneByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  /**
   * Elimina la cuenta y, si tiene un empleado STAFF vinculado sin historial,
   * también el empleado. Todo ocurre en una transacción: si alguna FK lo
   * impide, no se borra ninguna de las dos entidades.
   */
  async deleteAccount(id: string): Promise<DeleteUserAccountResult> {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          role: true,
          employee: { select: { id: true } },
        },
      });

      if (!target) {
        return { status: 'not_found' };
      }

      if (target.role === 'ADMIN') {
        const admins = await tx.user.count({ where: { role: 'ADMIN' } });
        if (admins <= 1) {
          return { status: 'last_admin' };
        }
      }

      if (target.employee && target.role !== 'STAFF') {
        return { status: 'linked_non_staff' };
      }

      if (target.employee) {
        await tx.employee.delete({ where: { id: target.employee.id } });
      }
      await tx.user.delete({ where: { id: target.id } });

      return { status: 'deleted', id: target.id };
    });
  }

  async updatePassword(
    id: string,
    hashedPassword: string,
    mustChangePassword: boolean,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { password: hashedPassword, mustChangePassword },
    });
  }
}
