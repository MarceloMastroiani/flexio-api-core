import { Injectable } from '@nestjs/common';
import { CustomersReportService } from '../../../reports/services/customers-report.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import { assertAllowedKeys, expectObject } from '../helpers/input.helper';
import { sanitizeName } from '../helpers/pii-mask.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetCustomersReportInput {
  from?: unknown;
  to?: unknown;
}

const MAX_RANKING = 10;

@Injectable()
export class GetCustomersReportTool implements AiChatTool<GetCustomersReportInput> {
  readonly name = 'get_customers_report';
  readonly label = 'Consultando reporte de clientes';
  readonly description =
    'Clientes activos, nuevos y recurrentes en el período, y rankings por gasto y por visitas (sin datos de contacto).';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    },
  };

  constructor(
    private readonly customersReportService: CustomersReportService,
  ) {}

  parseInput(raw: unknown): GetCustomersReportInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to']);
    return { from: input.from, to: input.to };
  }

  async execute(
    input: GetCustomersReportInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const report = await this.customersReportService.getReport({
      from: range.from,
      to: range.to,
      limit: MAX_RANKING,
    });
    const d = report.data;

    const mapRanking = (
      rows: typeof d.topBySpend,
    ): {
      customerId: string;
      name: string;
      visits: number;
      totalSpent: number;
    }[] =>
      rows.slice(0, MAX_RANKING).map((row) => ({
        customerId: row.customerId,
        name: sanitizeName(row.name),
        visits: row.visits,
        totalSpent: row.totalSpent,
      }));

    const topBySpend = mapRanking(d.topBySpend);
    const topByVisits = mapRanking(d.topByVisits);

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
      activeCustomers: d.activeCustomers,
      newCustomers: d.newCustomers,
      returningCustomers: d.returningCustomers,
      topBySpend,
      topByVisits,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Top clientes por gasto',
      columns: [
        { key: 'name', label: 'Cliente', format: 'text' },
        { key: 'visits', label: 'Visitas', format: 'number' },
        { key: 'totalSpent', label: 'Gasto', format: 'ARS' },
      ],
      rows: topBySpend.map((row) => ({
        name: row.name,
        visits: row.visits,
        totalSpent: row.totalSpent,
      })),
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Clientes del ${range.from} al ${range.to}: ${d.activeCustomers} activos`,
      rowCount: topBySpend.length + topByVisits.length,
    });
  }
}
