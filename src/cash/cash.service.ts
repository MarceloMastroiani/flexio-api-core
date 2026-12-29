import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateCashDto } from './dto/create-cash.dto';
import { UpdateCashDto } from './dto/update-cash.dto';
import { CashRepository } from './cash.repository';
import { hasPrismaErrorCode } from '../common/prisma/prisma-error.util';

const UNIQUE_VIOLATION = 'P2002';
const RECORD_NOT_FOUND = 'P2025';
const PAYMENT_ALREADY_EXISTS = 'Este turno ya tiene un pago registrado';

@Injectable()
export class CashService {
  constructor(private readonly cashRepository: CashRepository) {}

  // Create a new payment for the given appointment
  async createPayments(appointmentId: string, createCashDto: CreateCashDto) {
    const appointment =
      await this.cashRepository.findAppointmentForPayment(appointmentId);

    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }

    if (appointment.status === 'CANCELLED') {
      throw new BadRequestException(
        'Cannot register a payment for a cancelled appointment',
      );
    }

    if (appointment.payment) {
      throw new ConflictException(PAYMENT_ALREADY_EXISTS);
    }

    let amount = createCashDto.amount;
    if (amount === undefined) {
      if (
        appointment.priceAtTime === null ||
        appointment.priceAtTime === undefined
      ) {
        throw new BadRequestException(
          'amount is required when the appointment has no service',
        );
      }
      amount = Number(appointment.priceAtTime);
    }

    try {
      return await this.cashRepository.createPayment(appointmentId, {
        amount,
        method: createCashDto.method,
        notes: createCashDto.notes ?? null,
      });
    } catch (error) {
      if (hasPrismaErrorCode(error, UNIQUE_VIOLATION)) {
        throw new ConflictException(PAYMENT_ALREADY_EXISTS);
      }
      throw error;
    }
  }

  // Traer todos los pagos de un día con la fecha que se proporciona
  // cobros del día
  dailyPayments(date: string) {
    return this.cashRepository.getPaymentsByDate(date);
  }

  // Resumen del cierre de caja para la fecha indicada
  getCashClose(date: string) {
    return this.cashRepository.getCashClose(date);
  }

  // ========================================================== //

  // Get all payments for the given date
  findAllPayments() {
    return this.cashRepository.getAllPayments();
  }

  // Get a payment by its ID
  async findById(id: string) {
    const paymentById = await this.cashRepository.getPaymentById(id);

    if (!paymentById) {
      throw new NotFoundException('Payment not found');
    }

    return paymentById;
  }

  // Get all payments for the given appointment ID
  findByAppointmentId(appointmentId: string) {
    return this.cashRepository.getPaymentsByAppointmentId(appointmentId);
  }

  // Update a payment by its ID
  async updatePayment(id: string, updateCashDto: UpdateCashDto) {
    try {
      return await this.cashRepository.updatePayment(id, updateCashDto);
    } catch (error) {
      if (hasPrismaErrorCode(error, RECORD_NOT_FOUND)) {
        throw new NotFoundException('Payment not found');
      }
      throw error;
    }
  }

  // Remove a payment by its ID
  async removePayment(id: string) {
    try {
      return await this.cashRepository.removePayment(id);
    } catch (error) {
      if (hasPrismaErrorCode(error, RECORD_NOT_FOUND)) {
        throw new NotFoundException('Payment not found');
      }
      throw error;
    }
  }
}
