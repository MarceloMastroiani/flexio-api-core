import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicService } from './public.service';
import { CreatePublicAppointmentDto } from './dto/create-public-appointment.dto';
import { VerifyPublicAppointmentDto } from './dto/verify-public-appointment.dto';
import { PublicPhoneQueryDto } from './dto/public-phone-query.dto';
import { CancelPublicAppointmentDto } from './dto/cancel-public-appointment.dto';

@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  // Lista reducida de profesionales para el booking público (sin login)
  @Get('employees')
  listEmployees() {
    return this.publicService.listEmployees();
  }

  // Próximos turnos del cliente por teléfono (para gestionar/cancelar)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Get('appointments')
  listUpcoming(@Query() dto: PublicPhoneQueryDto) {
    return this.publicService.listUpcoming(dto.phone);
  }

  // Solicita la verificación de una reserva pública por email (aún no crea turno)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('appointments')
  createBooking(
    @Body() dto: CreatePublicAppointmentDto,
    @Ip() ip: string | undefined,
  ) {
    return this.publicService.createBooking(dto, ip);
  }

  // Verifica el email y crea el turno real
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @Post('appointments/verify')
  verifyBooking(@Body() dto: VerifyPublicAppointmentDto) {
    return this.publicService.verifyBooking(dto);
  }

  // Cancela un turno público (valida teléfono y anticipación mínima)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('appointments/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPublicAppointmentDto,
  ) {
    return this.publicService.cancel(id, dto.phone);
  }
}
