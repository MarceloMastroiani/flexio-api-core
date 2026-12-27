import { Injectable } from '@nestjs/common';
import { RevenueService } from '../../../reports/services/revenue.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalEnum,
} from '../helpers/input.helper';
import {
  finalizeToolResult,
  limitSeries,
} from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

const GRANULARITIES = ['day', 'week', 'month'] as const;
type Granularity = (typeof GRANULARITIES)[number];

interface GetRevenueInput {
  from?: unknown;
  to?: unknown;
  granularity?: Granularity | undefined;
}

@Injectable()
export class GetRevenueTool implements AiChatTool<GetRevenueInput> {
  readonly name = 'get_revenue';
  readonly label = 'Consultando ingresos';
  readonly description =
    'Ingresos cobrados por fecha de pago (paidAt) en ARS, cantidad de pagos, ticket promedio, desglose por método y serie temporal.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      granularity: { type: 'string', enum: ['day', 'week', 'month'] },
    },
  };

  constructor(private readonly revenueService: RevenueService) {}

  parseInput(raw: unknown): GetRevenueInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to', 'granularity']);
    const granularity = optionalEnum(
      input,
      'granularity',
      GRANULARITIES,
      'day',
    );
    return { from: input.from, to: input.to, granularity };
  }

  async execute(
    input: GetRevenueInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const granularity = input.granularity ?? 'day';
    const report = await this.revenueService.getRevenue({
      from: range.from,
      to: range.to,
      granularity,
      format: 'json',
    });
    const d = report.data;
    const seriesLimit = limitSeries(d.series);
    const truncated = seriesLimit.truncated;

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
        granularity: report.meta.granularity ?? granularity,
      },
      total: d.total,
      paymentsCount: d.paymentsCount,
      averageTicket: d.averageTicket,
      byMethod: d.byMethod,
      series: seriesLimit.points,
    };

    const blocks: AiChatBlock[] = [
      {
        type: 'metric_cards',
        title: 'Ingresos del período',
        currency: 'ARS',
        metrics: [
          {
            key: 'total',
            label: 'Ingresos',
            value: d.total,
            unit: 'ARS',
          },
          {
            key: 'paymentsCount',
            label: 'Cobros',
            value: d.paymentsCount,
            unit: 'count',
          },
          {
            key: 'averageTicket',
            label: 'Ticket promedio',
            value: d.averageTicket,
            unit: 'ARS',
          },
        ],
        meta: {
          from: report.meta.from,
          to: report.meta.to,
          timezone: report.meta.timezone,
        },
      },
      {
        type: 'time_series',
        title: 'Ingresos por período',
        xAxis: { key: 'date', label: 'Fecha' },
        yAxis: { label: 'ARS', unit: 'ARS' },
        series: [
          {
            name: 'Ingresos',
            points: seriesLimit.points.map((point) => ({
              x: point.date,
              y: point.total,
            })),
          },
        ],
        meta: {
          from: report.meta.from,
          to: report.meta.to,
          timezone: report.meta.timezone,
          granularity,
        },
      },
    ];

    return finalizeToolResult({
      data,
      blocks,
      summary: `Ingresos del ${range.from} al ${range.to}: ARS ${d.total}`,
      rowCount: seriesLimit.points.length,
      truncated,
    });
  }
}
