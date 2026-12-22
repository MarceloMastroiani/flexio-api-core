import { IsString, Matches } from 'class-validator';
import {
  INVALID_VERIFICATION_MESSAGE,
  VERIFICATION_TOKEN_PATTERN,
} from '../../booking-verification/booking-verification.constants';

export class VerifyPublicAppointmentDto {
  @IsString()
  @Matches(VERIFICATION_TOKEN_PATTERN, {
    message: INVALID_VERIFICATION_MESSAGE,
  })
  token!: string;
}
