import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateAuthDto } from './dto/create-auth.dto';
import { AuthRepository } from './auth.repository';
import { User } from '../../generated/prisma/client';
import { hasPrismaErrorCode } from '../common/prisma/prisma-error.util';
import {
  comparePassword,
  generateTemporaryPassword,
  hashPassword,
} from '../common/helpers/hash-password.helpers';
import { JwtService } from '@nestjs/jwt';
import { ProfileUser, SafeUser } from './dto/login-auth.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

type LoginUser = Pick<User, 'id' | 'email' | 'role'> & {
  mustChangePassword?: boolean;
  createdAt?: Date;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly authRepository: AuthRepository,
    private readonly jwtService: JwtService,
  ) {}
  // ============================================================
  // AUTHENTICATION
  // ============================================================

  async validateUser(email: string, password: string): Promise<SafeUser> {
    const user = await this.authRepository.findOneByEmail(email);
    if (!user) {
      throw new HttpException('Invalid credentials', HttpStatus.UNAUTHORIZED);
    }

    const passwordMatch = await comparePassword(password, user.password);
    if (!passwordMatch) {
      throw new HttpException('Invalid credentials', HttpStatus.UNAUTHORIZED);
    }

    const { password: _, ...result } = user;
    return result;
  }

  login(user: LoginUser) {
    const payload = {
      email: user.email,
      sub: user.id,
      role: user.role,
      mustChangePassword: user.mustChangePassword ?? false,
    };
    return {
      access_token: this.jwtService.sign(payload),
    };
  }

  async getProfile(userId: string): Promise<ProfileUser> {
    const user = await this.authRepository.findProfile(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      userId: user.id,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      employeeId: user.employee?.id ?? null,
    };
  }

  async changeOwnPassword(
    userId: string,
    changePasswordDto: ChangePasswordDto,
  ) {
    const user = await this.authRepository.findOneWithPassword(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const passwordMatch = await comparePassword(
      changePasswordDto.currentPassword,
      user.password,
    );
    if (!passwordMatch) {
      throw new BadRequestException('La contraseña actual no es correcta');
    }

    if (changePasswordDto.newPassword === changePasswordDto.currentPassword) {
      throw new BadRequestException(
        'La nueva contraseña debe ser distinta de la actual',
      );
    }

    const hashedPassword = await hashPassword(changePasswordDto.newPassword);
    await this.authRepository.updatePassword(userId, hashedPassword, false);

    // Token nuevo con mustChangePassword=false para que el RolesGuard permita seguir.
    return this.login({
      id: user.id,
      email: user.email,
      role: user.role,
      mustChangePassword: false,
    });
  }

  async resetPassword(
    userId: string,
    resetPasswordDto: ResetPasswordDto,
  ): Promise<{ temporaryPassword: string }> {
    const user = await this.authRepository.findOne(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const temporaryPassword =
      resetPasswordDto.password?.trim() || generateTemporaryPassword();
    const hashedPassword = await hashPassword(temporaryPassword);
    await this.authRepository.updatePassword(userId, hashedPassword, true);

    return { temporaryPassword };
  }

  // ============================================================
  // USER
  // ============================================================
  async createUser(createAuthDto: CreateAuthDto) {
    return this.authRepository.create(createAuthDto);
  }

  async findAllUsers() {
    return this.authRepository.findAll();
  }

  async findOneUser(id: string) {
    const user = await this.authRepository.findOne(id);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async deleteUser(id: string, requesterId: string): Promise<void> {
    if (id === requesterId) {
      throw new BadRequestException('No podés eliminar tu propia cuenta');
    }

    try {
      const result = await this.authRepository.deleteAccount(id);

      switch (result.status) {
        case 'not_found':
          throw new NotFoundException('User not found');
        case 'last_admin':
          throw new ConflictException(
            'No se puede eliminar el último usuario ADMIN',
          );
        case 'linked_non_staff':
          throw new ConflictException(
            'El usuario está vinculado a un empleado con un rol distinto de STAFF',
          );
        case 'deleted':
          return;
      }
    } catch (error) {
      if (hasPrismaErrorCode(error, 'P2003')) {
        throw new ConflictException(
          'El usuario está vinculado a un empleado con turnos o solicitudes asociadas',
        );
      }
      throw error;
    }
  }
}
