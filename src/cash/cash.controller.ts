import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CashService } from './cash.service';
import { CreateCashDto } from './dto/create-cash.dto';
import { UpdateCashDto } from './dto/update-cash.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorador';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

@ApiTags('cash')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('cash')
export class CashController {
  constructor(private readonly cashService: CashService) {}

  @Post(':appointmentId')
  createPayments(
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
    @Body() createCashDto: CreateCashDto,
  ) {
    return this.cashService.createPayments(appointmentId, createCashDto);
  }

  @Get('payments/day')
  dailyPayments(@Query('date') date: string) {
    return this.cashService.dailyPayments(date);
  }

  @Get('payments/cash-close')
  cashClose(@Query('date') date: string) {
    return this.cashService.getCashClose(date);
  }

  // ========================================================== //

  @Get()
  findAllPayments() {
    return this.cashService.findAllPayments();
  }

  @Get('appointment/:appointmentId')
  findPaymentsByAppointmentId(
    @Param('appointmentId', ParseUUIDPipe) appointmentId: string,
  ) {
    return this.cashService.findByAppointmentId(appointmentId);
  }

  @Get(':id')
  findOnePayment(@Param('id', ParseUUIDPipe) id: string) {
    return this.cashService.findById(id);
  }

  @Patch(':id')
  updatePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCashDto: UpdateCashDto,
  ) {
    return this.cashService.updatePayment(id, updateCashDto);
  }

  @Delete(':id')
  removePayment(@Param('id', ParseUUIDPipe) id: string) {
    return this.cashService.removePayment(id);
  }
}
