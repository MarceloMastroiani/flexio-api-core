import { Injectable } from '@nestjs/common';
import { Payment, PaymentMethod, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { UpdateCashDto } from './dto/update-cash.dto';
import { resolveRange } from '../common/helpers/date-range.helper';
import { round2, sumRound2 } from '../common/helpers/money.helper';

const PAYMENT_METHODS = Object.values(PaymentMethod);

type PaymentWithAppointment = Prisma.PaymentGetPayload<{
  include: {
    appointment: {
      include: { service: true; customer: true };
    };
  };
}>;

@Injectable()
export class CashRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAppointmentForPayment(appointmentId: string) {
    return this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { payment: { select: { id: true } } },
    });
  }

  async createPayment(
    appointmentId: string,
    data: {
      amount: number;
      method: PaymentMethod;
      notes: string | null;
    },
  ): Promise<Payment> {
    return this.prisma.payment.create({
      data: {
        amount: data.amount,
        method: data.method,
        notes: data.notes,
        appointmentId,
      },
    });
  }

  async getPaymentsByDate(date: string): Promise<PaymentWithAppointment[]> {
    // Día local del negocio convertido a intervalo UTC semiabierto.
    const range = resolveRange({ from: date, to: date });
    return this.findPaymentsInRange(range.fromUtc, range.toUtcExclusive);
  }

  async getCashClose(date: string) {
    const range = resolveRange({ from: date, to: date });
    const payments = await this.findPaymentsInRange(
      range.fromUtc,
      range.toUtcExclusive,
    );
    return this.buildCashClose(payments, range.from);
  }

  private findPaymentsInRange(
    fromUtc: Date,
    toUtcExclusive: Date,
  ): Promise<PaymentWithAppointment[]> {
    return this.prisma.payment.findMany({
      where: {
        paidAt: { gte: fromUtc, lt: toUtcExclusive },
      },
      include: {
        appointment: {
          include: { service: true, customer: true },
        },
      },
    });
  }

  // Resumen del cierre de caja del día
  private buildCashClose(payments: PaymentWithAppointment[], date: string) {
    const byMethod = Object.fromEntries(
      PAYMENT_METHODS.map((method) => [method, 0]),
    ) as Record<PaymentMethod, number>;

    const serviceCount: Record<string, number> = {};
    let paymentsWithoutService = 0;

    for (const payment of payments) {
      const amount = Number(payment.amount);
      byMethod[payment.method] = round2(
        (byMethod[payment.method] ?? 0) + amount,
      );

      const serviceName = payment.appointment.service?.name;
      if (serviceName) {
        serviceCount[serviceName] = (serviceCount[serviceName] ?? 0) + 1;
      } else {
        paymentsWithoutService += 1;
      }
    }

    const topServiceEntry = Object.entries(serviceCount).sort(
      (a, b) => b[1] - a[1],
    )[0];
    const total = sumRound2(payments.map((p) => Number(p.amount)));

    return {
      date,
      total,
      paymentsCount: payments.length,
      byMethod: {
        CASH: byMethod.CASH,
        TRANSFER: byMethod.TRANSFER,
        CARD: byMethod.CARD,
        MERCADOPAGO: byMethod.MERCADOPAGO,
      },
      topService: topServiceEntry
        ? { name: topServiceEntry[0], count: topServiceEntry[1] }
        : null,
      paymentsWithoutService,
      payments: payments.map((p) => ({
        id: p.id,
        amount: round2(Number(p.amount)),
        method: p.method,
        notes: p.notes,
        paidAt: p.paidAt,
        customer: p.appointment.customer?.name ?? null,
        service: p.appointment.service?.name ?? null,
      })),
    };
  }

  // ========================================================== //

  async getAllPayments(): Promise<Payment[]> {
    return this.prisma.payment.findMany();
  }

  async getPaymentById(paymentId: string): Promise<Payment | null> {
    return this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
  }

  async getPaymentsByAppointmentId(appointmentId: string): Promise<Payment[]> {
    return this.prisma.payment.findMany({
      where: { appointmentId },
    });
  }

  async updatePayment(
    paymentId: string,
    updateCashDto: UpdateCashDto,
  ): Promise<Payment> {
    const data: Prisma.PaymentUpdateInput = {};
    if (updateCashDto.amount !== undefined) data.amount = updateCashDto.amount;
    if (updateCashDto.method !== undefined) data.method = updateCashDto.method;
    if (updateCashDto.notes !== undefined) data.notes = updateCashDto.notes;

    return this.prisma.payment.update({
      where: { id: paymentId },
      data,
    });
  }

  async removePayment(paymentId: string): Promise<Payment> {
    return this.prisma.payment.delete({
      where: { id: paymentId },
    });
  }
}
