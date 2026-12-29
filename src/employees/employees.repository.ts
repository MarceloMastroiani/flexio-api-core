import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { CreateEmployeeWithUserDto } from './dto/create-employee-with-user.dto';
import { Employee, Prisma } from '../../generated/prisma/client';
import { UpdateEmployeeDto } from './dto/update-employee.dto';

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export type DeleteEmployeeResult =
  | { status: 'deleted'; employee: Employee }
  | { status: 'not_found' }
  | { status: 'linked_non_staff' };

@Injectable()
export class EmployeesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Alta de empleado en un solo paso: User (STAFF) + Employee en una transacción.
   */
  async createEmployeeWithUser(
    createEmployeeDto: CreateEmployeeWithUserDto,
    hashedPassword: string,
  ): Promise<Employee> {
    const { availability, name, email, slotMinutes } = createEmployeeDto;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          role: 'STAFF',
          mustChangePassword: true,
        },
        select: { id: true },
      });

      return tx.employee.create({
        data: {
          name,
          email,
          availability: toJsonValue(availability),
          slotMinutes: slotMinutes ?? 30,
          userId: user.id,
        },
      });
    });
  }

  async createEmployee(
    createEmployeeDto: CreateEmployeeDto,
    userId: string,
  ): Promise<Employee> {
    const { availability, name, email, slotMinutes } = createEmployeeDto;

    const newEmployee = await this.prisma.employee.create({
      data: {
        name,
        email: email ?? null,
        availability: toJsonValue(availability),
        slotMinutes: slotMinutes ?? 30,
        userId,
      },
    });
    return newEmployee;
  }

  async findAllEmployees(): Promise<Employee[]> {
    return this.prisma.employee.findMany();
  }

  // Solo id y nombre, para el booking público
  async findPublicEmployees(): Promise<Pick<Employee, 'id' | 'name'>[]> {
    return this.prisma.employee.findMany({
      select: { id: true, name: true },
    });
  }

  async findOneEmployee(id: string): Promise<Employee | null> {
    return this.prisma.employee.findUnique({
      where: { id },
    });
  }

  async findByUserId(userId: string): Promise<Employee | null> {
    return this.prisma.employee.findUnique({
      where: { userId },
    });
  }

  /**
   * Elimina el empleado y, si tiene una cuenta STAFF vinculada, también la
   * cuenta. La transacción evita dejar usuarios huérfanos o empleados a medio
   * borrar si existen turnos o verificaciones que referencian al empleado.
   */
  async deleteEmployeeWithUser(id: string): Promise<DeleteEmployeeResult> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.employee.findUnique({
        where: { id },
        select: {
          userId: true,
          user: { select: { id: true, role: true } },
        },
      });

      if (!existing) {
        return { status: 'not_found' };
      }

      if (existing.user && existing.user.role !== 'STAFF') {
        return { status: 'linked_non_staff' };
      }

      const employee = await tx.employee.delete({ where: { id } });

      if (existing.user) {
        await tx.user.delete({ where: { id: existing.user.id } });
      }

      return { status: 'deleted', employee };
    });
  }

  async updateEmployee(
    id: string,
    updateEmployeeDto: UpdateEmployeeDto,
  ): Promise<Employee | null> {
    const data: Prisma.EmployeeUpdateInput = {};

    if (updateEmployeeDto.name !== undefined)
      data.name = updateEmployeeDto.name;
    if (updateEmployeeDto.email !== undefined)
      data.email = updateEmployeeDto.email;
    if (updateEmployeeDto.slotMinutes !== undefined) {
      data.slotMinutes = updateEmployeeDto.slotMinutes;
    }
    if (updateEmployeeDto.availability !== undefined) {
      data.availability = toJsonValue(updateEmployeeDto.availability);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.employee.findUnique({
        where: { id },
        select: { userId: true },
      });
      if (!existing) {
        return null;
      }

      const updated = await tx.employee.update({
        where: { id },
        data,
      });

      if (updateEmployeeDto.email !== undefined && existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { email: updateEmployeeDto.email },
        });
      }

      return updated;
    });
  }
}
