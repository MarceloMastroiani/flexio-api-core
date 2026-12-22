import { PaymentMethod } from '../../../generated/prisma/client';
import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsPositive,
  Max,
} from 'class-validator';

export class CreateCashDto {
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(99999999)
  amount?: number | undefined;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsString()
  @IsOptional()
  notes?: string | undefined;
}
