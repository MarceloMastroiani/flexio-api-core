import { IsInt, Max, Min } from 'class-validator';
import { MAX_EXTRA_SLOTS } from '../appointments.constants';

export class ExtendAppointmentDto {
  @IsInt()
  @Min(1)
  @Max(MAX_EXTRA_SLOTS)
  slots!: number;
}
