import { Injectable } from '@nestjs/common';
import { CustomersReportService } from '../../../reports/services/customers-report.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { daysSince } from '../helpers/date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalInteger,
} from '../helpers/input.helper';
import { sanitizeName } from '../helpers/pii-mask.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetInactiveCustomersInput {
  days?: number | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

@Injectable()
export class GetInactiveCustomersTool implements AiChatTool<GetInactiveCustomersInput> {
  readonly name = 'get_inactive_customers';
  readonly label = 'Consultando clientes inactivos';
  readonly description =
    'Clientes sin turnos completados en los últimos N días, con última visita; sin datos de contacto.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      days: { type: 'integer', minimum: 7, maximum: 730, default: 60 },
      page: { type: 'integer', minimum: 1, default: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
    },
  };

  constructor(
    private readonly customersReportService: CustomersReportService,
  ) {}

  parseInput(raw: unknown): GetInactiveCustomersInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['days', 'page', 'pageSize']);
    return {
      days: optionalInteger(input, 'days', {
        min: 7,
        max: 730,
        defaultValue: 60,
      }),
      page: optionalInteger(input, 'page', {
        min: 1,
        defaultValue: 1,
      }),
      pageSize: optionalInteger(input, 'pageSize', {
        min: 1,
        max: 50,
        defaultValue: 20,
      }),
    };
  }

  async execute(
    input: GetInactiveCustomersInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const days = input.days ?? 60;
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 20;
    const report = await this.customersReportService.getInactive({
      days,
      page,
      pageSize,
    });
    const d = report.data;

    const items = d.items.map((item) => ({
      customerId: item.customerId,
      name: sanitizeName(item.name),
      lastVisitAt: item.lastVisitAt,
      daysInactive: item.lastVisitAt
        ? daysSince(item.lastVisitAt, ctx.now)
        : null,
    }));

    const truncated = page * pageSize < d.total;
    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
      items,
      page: d.page,
      pageSize: d.pageSize,
      total: d.total,
      truncated,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Clientes inactivos',
      columns: [
        { key: 'name', label: 'Cliente', format: 'text' },
        { key: 'lastVisitAt', label: 'Última visita', format: 'datetime' },
        { key: 'daysInactive', label: 'Días sin visitar', format: 'number' },
      ],
      rows: items.map((item) => ({
        name: item.name,
        lastVisitAt: item.lastVisitAt,
        daysInactive: item.daysInactive,
      })),
      ...(truncated ? { truncated: true } : {}),
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Clientes inactivos: ${items.length} de ${d.total} (página ${d.page})`,
      rowCount: items.length,
      truncated,
    });
  }
}
