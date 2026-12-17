import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { Payment, Prisma } from '../../generated/prisma/client';
import { CreateCashDto } from './dto/create-cash.dto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { UpdateCashDto } from './dto/update-cash.dto';
import { resolveRange } from '../reports/helpers/date-range.helper';

@Injectable()
export class CashRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createPayment(
    appointmentId: string,
    createCashDto: CreateCashDto,
  ): Promise<Payment> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
    });

    if (!appointment) {
      throw new HttpException('Appointment not found', HttpStatus.NOT_FOUND);
    }

    const newPayment = await this.prisma.payment.create({
      data: {
        amount: createCashDto.amount,
        method: createCashDto.method,
        notes: createCashDto.notes ?? null,
        appointmentId,
      },
    });

    return newPayment;
  }

  async getPaymentsByDate(date: string): Promise<Payment[]> {
    // Día local del negocio convertido a intervalo UTC semiabierto.
    const range = resolveRange({ from: date, to: date });

    const payments = await this.prisma.payment.findMany({
      where: {
        paidAt: { gte: range.fromUtc, lt: range.toUtcExclusive },
      },
      include: {
        appointment: {
          include: { service: true, customer: true },
        },
      },
    });

    return payments;
  }

  async getCashClose(date: string) {
    const payments = await this.getPaymentsByDate(date);
    return payments;
    // return this.buildCashClose(payments);
  }

  // Resumen del cierre de caja
  // private buildCashClose(payments) {
  //   // Total del día
  //     const total = payments.reduce(
  //       (sum, p) => sum + Number(p.amount), 0
  //     );

  //     // Desglose por método de pago
  //     const byMethod = payments.reduce((acc, p) => {
  //       acc[p.method] = (acc[p.method] ?? 0) + Number(p.amount);
  //       return acc;
  //     }, {} as Record<string, number>);

  //     // Servicio más vendido
  //     const serviceCount = payments.reduce((acc, p) => {
  //       const name = p.appointment.service.name;
  //       acc[name] = (acc[name] ?? 0) + 1;
  //       return acc;
  //     }, {} as Record<string, number>);

  //     const topService = Object.entries(serviceCount)
  //       .sort((a, b) => b[1] - a[1])[0];

  //     return {
  //       date: payments[0]?.paidAt ?? new Date(),
  //       totalAmount: total,
  //       totalPayments: payments.length,
  //       byMethod: {
  //         CASH:        byMethod.CASH        ?? 0,
  //         TRANSFER:    byMethod.TRANSFER    ?? 0,
  //         CARD:        byMethod.CARD        ?? 0,
  //         MERCADOPAGO: byMethod.MERCADOPAGO ?? 0,
  //       },
  //       topService: topService
  //         ? { name: topService[0], count: topService[1] }
  //         : null,
  //       payments: payments.map(p => ({
  //         id:         p.id,
  //         amount:     Number(p.amount),
  //         method:     p.method,
  //         notes:      p.notes,
  //         paidAt:     p.paidAt,
  //         customer:   p.appointment.customer.name,
  //         service:    p.appointment.service.name,
  //       })),
  //     };
  // }

  // ========================================================== //

  async getAllPayments(): Promise<Payment[]> {
    const payments = await this.prisma.payment.findMany();

    return payments;
  }

  async getPaymentById(paymentId: string): Promise<Payment | null> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });

    return payment;
  }

  async getPaymentsByAppointmentId(appointmentId: string): Promise<Payment[]> {
    const payments = await this.prisma.payment.findMany({
      where: { appointmentId },
    });

    return payments;
  }

  async updatePayment(
    paymentId: string,
    updateCashDto: UpdateCashDto,
  ): Promise<Payment | null> {
    const data: Prisma.PaymentUpdateInput = {};
    if (updateCashDto.amount !== undefined) data.amount = updateCashDto.amount;
    if (updateCashDto.method !== undefined) data.method = updateCashDto.method;
    if (updateCashDto.notes !== undefined) data.notes = updateCashDto.notes;

    const updatedPayment = await this.prisma.payment.update({
      where: { id: paymentId },
      data,
    });

    return updatedPayment;
  }

  async removePayment(paymentId: string): Promise<Payment | null> {
    const removedPayment = await this.prisma.payment.delete({
      where: { id: paymentId },
    });

    return removedPayment;
  }
}
