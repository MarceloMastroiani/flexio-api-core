import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateServiceDto {
  @IsString()
  name!: string;

  @IsNumber()
  price!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  // Duración informativa: no se usa para calcular slots.
  @IsOptional()
  @IsInt()
  @Min(1)
  duration?: number;
}
