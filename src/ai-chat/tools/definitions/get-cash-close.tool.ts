import { Injectable } from '@nestjs/common';
import { CashService } from '../../../cash/cash.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import {
  optionalLocalDate,
  previousLocalDay,
  todayInTimezone,
} from '../helpers/date-input.helper';
import { assertAllowedKeys, expectObject } from '../helpers/input.helper';
import { sanitizeName } from '../helpers/pii-mask.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetCashCloseInput {
  date?: string | undefined;
}

const MAX_PAYMENTS_LISTED = 20;

@Injectable()
export class GetCashCloseTool implements AiChatTool<GetCashCloseInput> {
  readonly name = 'get_cash_close';
  readonly label = 'Consultando cierre de caja';
  readonly description =
    'Cierre de caja de un día local: total cobrado, cantidad de pagos, desglose por método, servicio top y pagos sin servicio (sin notas ni datos de contacto).';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      date: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: 'Fecha local YYYY-MM-DD (default ayer)',
      },
    },
  };

  constructor(private readonly cashService: CashService) {}

  parseInput(raw: unknown): GetCashCloseInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['date']);
    return { date: input.date as string | undefined };
  }

  async execute(
    input: GetCashCloseInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const today = todayInTimezone(ctx.timezone, ctx.now);
    const parsedDate = optionalLocalDate(input.date, ctx.timezone, 'date');
    const date = parsedDate ?? previousLocalDay(today, ctx.timezone);

    const result = await this.cashService.getCashClose(date);
    const truncated = result.payments.length > MAX_PAYMENTS_LISTED;
    const payments = result.payments
      .slice(0, MAX_PAYMENTS_LISTED)
      .map((payment) => ({
        amount: payment.amount,
        method: payment.method,
        serviceName: payment.service ? sanitizeName(payment.service) : null,
      }));

    const data = {
      date: result.date,
      total: result.total,
      paymentsCount: result.paymentsCount,
      byMethod: result.byMethod,
      topService: result.topService
        ? {
            name: sanitizeName(result.topService.name),
            count: result.topService.count,
          }
        : null,
      paymentsWithoutService: result.paymentsWithoutService,
      payments,
      truncated,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: `Pagos del ${date}`,
      columns: [
        { key: 'amount', label: 'Monto', format: 'ARS' },
        { key: 'method', label: 'Método', format: 'text' },
        { key: 'serviceName', label: 'Servicio', format: 'text' },
      ],
      rows: payments.map((payment) => ({
        amount: payment.amount,
        method: payment.method,
        serviceName: payment.serviceName,
      })),
      ...(truncated ? { truncated: true } : {}),
      meta: { from: date, to: date, timezone: ctx.timezone },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Caja del ${date}: ARS ${result.total} (${result.paymentsCount} pagos)`,
      rowCount: payments.length,
      truncated,
    });
  }
}
