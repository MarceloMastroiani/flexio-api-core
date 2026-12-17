import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { PaymentMethod } from '../../../generated/prisma/client';
import { CreateCashDto } from './create-cash.dto';

async function errorsFor(data: Record<string, unknown>) {
  const dto = plainToInstance(CreateCashDto, data);
  return validate(dto);
}

describe('CreateCashDto', () => {
  it('acepta un pago sin amount (usa priceAtTime)', async () => {
    const errors = await errorsFor({ method: PaymentMethod.CASH });
    expect(errors).toHaveLength(0);
  });

  it('acepta amount positivo dentro del máximo', async () => {
    const errors = await errorsFor({
      method: PaymentMethod.CASH,
      amount: 99999999,
      notes: 'ok',
    });
    expect(errors).toHaveLength(0);
  });

  it('rechaza amount cero o negativo', async () => {
    await expect(
      errorsFor({ method: PaymentMethod.CASH, amount: 0 }),
    ).resolves.not.toHaveLength(0);
    await expect(
      errorsFor({ method: PaymentMethod.CASH, amount: -10 }),
    ).resolves.not.toHaveLength(0);
  });

  it('rechaza amount mayor a 99999999', async () => {
    const errors = await errorsFor({
      method: PaymentMethod.CASH,
      amount: 100000000,
    });
    expect(errors).toHaveLength(1);
  });

  it('rechaza método inválido', async () => {
    const errors = await errorsFor({ method: 'BITCOIN', amount: 100 });
    expect(errors).toHaveLength(1);
  });
});
