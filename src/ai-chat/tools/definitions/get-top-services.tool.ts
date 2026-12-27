import { Injectable } from '@nestjs/common';
import { ServicesReportService } from '../../../reports/services/services-report.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalEnum,
  optionalInteger,
} from '../helpers/input.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

const ORDER_BY = ['count', 'revenue'] as const;
type OrderBy = (typeof ORDER_BY)[number];

interface GetTopServicesInput {
  from?: unknown;
  to?: unknown;
  limit?: number | undefined;
  orderBy?: OrderBy | undefined;
}

@Injectable()
export class GetTopServicesTool implements AiChatTool<GetTopServicesInput> {
  readonly name = 'get_top_services';
  readonly label = 'Consultando ranking de servicios';
  readonly description =
    'Ranking de servicios por cantidad de turnos o por ingresos, con participación.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
      orderBy: { type: 'string', enum: ['count', 'revenue'] },
    },
  };

  constructor(private readonly servicesReportService: ServicesReportService) {}

  parseInput(raw: unknown): GetTopServicesInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to', 'limit', 'orderBy']);
    const limit = optionalInteger(input, 'limit', {
      min: 1,
      max: 20,
      defaultValue: 10,
    });
    const orderBy = optionalEnum(input, 'orderBy', ORDER_BY, 'count');
    return { from: input.from, to: input.to, limit, orderBy };
  }

  async execute(
    input: GetTopServicesInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const report = await this.servicesReportService.getTop({
      from: range.from,
      to: range.to,
      limit: input.limit ?? 10,
      orderBy: input.orderBy ?? 'count',
    });
    const d = report.data;
    const services = d.services.map((service) => ({
      serviceId: service.serviceId,
      name: service.name,
      count: service.count,
      revenue: service.revenue,
      sharePct: service.sharePct,
    }));

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
      completedAppointments: d.completedAppointments,
      appointmentsWithServices: d.appointmentsWithServices,
      appointmentsWithoutServices: d.appointmentsWithoutServices,
      coveragePct: d.coveragePct,
      services,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Ranking de servicios',
      columns: [
        { key: 'name', label: 'Servicio', format: 'text' },
        { key: 'count', label: 'Turnos', format: 'number' },
        { key: 'revenue', label: 'Ingresos', format: 'ARS' },
        { key: 'sharePct', label: 'Participación', format: 'pct' },
      ],
      rows: services.map((service) => ({
        name: service.name,
        count: service.count,
        revenue: service.revenue,
        sharePct: service.sharePct,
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
      summary: `Ranking de ${services.length} servicios del ${range.from} al ${range.to}`,
      rowCount: services.length,
    });
  }
}
