import { Injectable } from '@nestjs/common';
import {
  SummaryService,
  type SummaryMetric,
} from '../../../reports/services/summary.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import {
  assertAllowedKeys,
  expectObject,
  optionalBoolean,
} from '../helpers/input.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetSummaryInput {
  from?: unknown;
  to?: unknown;
  compare?: boolean | undefined;
}

interface NormalizedMetric {
  value: number | null;
  previous?: number;
  changePct?: number | null;
}

function normalizeMetric(
  metric: SummaryMetric | null,
): NormalizedMetric | null {
  if (metric === null) return null;
  if (typeof metric === 'number') return { value: metric };
  const normalized: NormalizedMetric = {
    value: metric.value,
    previous: metric.previous,
    changePct: metric.changePct,
  };
  return normalized;
}

@Injectable()
export class GetSummaryTool implements AiChatTool<GetSummaryInput> {
  readonly name = 'get_summary';
  readonly label = 'Consultando resumen del período';
  readonly description =
    'Resumen ejecutivo del período: ingresos, cobros, ticket promedio, turnos, tasas, clientes nuevos y ocupación, con comparación contra el período anterior.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: 'Fecha local inicial YYYY-MM-DD (default hace 30 días)',
      },
      to: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: 'Fecha local final YYYY-MM-DD (default hoy)',
      },
      compare: {
        type: 'boolean',
        description: 'Comparar contra el período anterior (default true)',
      },
    },
  };

  constructor(private readonly summaryService: SummaryService) {}

  parseInput(raw: unknown): GetSummaryInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to', 'compare']);
    return {
      from: input.from,
      to: input.to,
      compare: optionalBoolean(input, 'compare', true),
    };
  }

  async execute(
    input: GetSummaryInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const compare = input.compare ?? true;

    const report = await this.summaryService.getSummary({
      from: range.from,
      to: range.to,
      compare,
    });

    const d = report.data;
    const metrics = {
      revenue: normalizeMetric(d.revenue),
      paymentsCount: normalizeMetric(d.paymentsCount),
      averageTicket: normalizeMetric(d.averageTicket),
      appointmentsTotal: normalizeMetric(d.appointmentsTotal),
      completionRatePct: normalizeMetric(d.completionRatePct),
      cancellationRatePct: normalizeMetric(d.cancellationRatePct),
      newCustomers: normalizeMetric(d.newCustomers),
      occupancyPct: normalizeMetric(d.occupancyPct),
    };

    const metricCards: AiChatBlock = {
      type: 'metric_cards',
      title: 'Resumen del período',
      currency: 'ARS',
      metrics: [
        {
          key: 'revenue',
          label: 'Ingresos',
          value: metrics.revenue?.value ?? null,
          unit: 'ARS',
          ...(metrics.revenue?.changePct !== undefined
            ? { changePct: metrics.revenue.changePct }
            : {}),
        },
        {
          key: 'paymentsCount',
          label: 'Cobros',
          value: metrics.paymentsCount?.value ?? null,
          unit: 'count',
          ...(metrics.paymentsCount?.changePct !== undefined
            ? { changePct: metrics.paymentsCount.changePct }
            : {}),
        },
        {
          key: 'averageTicket',
          label: 'Ticket promedio',
          value: metrics.averageTicket?.value ?? null,
          unit: 'ARS',
          ...(metrics.averageTicket?.changePct !== undefined
            ? { changePct: metrics.averageTicket.changePct }
            : {}),
        },
        {
          key: 'appointmentsTotal',
          label: 'Turnos',
          value: metrics.appointmentsTotal?.value ?? null,
          unit: 'count',
          ...(metrics.appointmentsTotal?.changePct !== undefined
            ? { changePct: metrics.appointmentsTotal.changePct }
            : {}),
        },
        {
          key: 'completionRatePct',
          label: 'Tasa de completado',
          value: metrics.completionRatePct?.value ?? null,
          unit: 'pct',
          ...(metrics.completionRatePct?.changePct !== undefined
            ? { changePct: metrics.completionRatePct.changePct }
            : {}),
        },
        {
          key: 'cancellationRatePct',
          label: 'Tasa de cancelación',
          value: metrics.cancellationRatePct?.value ?? null,
          unit: 'pct',
          ...(metrics.cancellationRatePct?.changePct !== undefined
            ? { changePct: metrics.cancellationRatePct.changePct }
            : {}),
        },
        {
          key: 'newCustomers',
          label: 'Clientes nuevos',
          value: metrics.newCustomers?.value ?? null,
          unit: 'count',
          ...(metrics.newCustomers?.changePct !== undefined
            ? { changePct: metrics.newCustomers.changePct }
            : {}),
        },
        {
          key: 'occupancyPct',
          label: 'Ocupación',
          value: metrics.occupancyPct?.value ?? null,
          unit: 'pct',
          ...(metrics.occupancyPct?.changePct !== undefined
            ? { changePct: metrics.occupancyPct.changePct }
            : {}),
        },
      ],
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
        ...(report.meta.comparison
          ? { comparison: report.meta.comparison }
          : {}),
      },
    };

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
        ...(report.meta.comparison
          ? { comparison: report.meta.comparison }
          : {}),
      },
      metrics,
      topService: d.topService,
      notes: [
        'Ingresos calculados por fecha de cobro (paidAt) en ARS.',
        compare
          ? 'changePct null significa que no hay base de comparación.'
          : 'Comparación deshabilitada (compare=false).',
      ],
    };

    return finalizeToolResult({
      data,
      blocks: [metricCards],
      summary: `Resumen del período ${range.from} al ${range.to}`,
      rowCount: 1,
    });
  }
}
