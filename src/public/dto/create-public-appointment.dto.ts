import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreatePublicAppointmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsString()
  @IsNotEmpty()
  phone!: string;

  @Transform(({ value }: TransformFnParams): unknown => {
    const raw: unknown = value;
    return typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  })
  @IsEmail()
  email!: string;

  @IsUUID()
  employeeId!: string;

  @IsDateString()
  startsAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | undefined;

  // Honeypot: si viene completo, se responde 202 sin crear nada.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string | undefined;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  captchaToken?: string | undefined;
}
