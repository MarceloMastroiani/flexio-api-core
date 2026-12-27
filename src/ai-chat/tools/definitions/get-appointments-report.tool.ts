import { Injectable } from '@nestjs/common';
import { AppointmentsReportService } from '../../../reports/services/appointments-report.service';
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

interface GetAppointmentsReportInput {
  from?: unknown;
  to?: unknown;
  granularity?: Granularity | undefined;
}

@Injectable()
export class GetAppointmentsReportTool implements AiChatTool<GetAppointmentsReportInput> {
  readonly name = 'get_appointments_report';
  readonly label = 'Consultando reporte de turnos';
  readonly description =
    'Cantidad de turnos por estado, tasas de completado/cancelación, turnos extendidos y serie temporal de turnos.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      granularity: { type: 'string', enum: ['day', 'week', 'month'] },
    },
  };

  constructor(
    private readonly appointmentsReportService: AppointmentsReportService,
  ) {}

  parseInput(raw: unknown): GetAppointmentsReportInput {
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
    input: GetAppointmentsReportInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const granularity = input.granularity ?? 'day';
    const report = await this.appointmentsReportService.getReport({
      from: range.from,
      to: range.to,
      granularity,
      format: 'json',
    });
    const d = report.data;
    const seriesLimit = limitSeries(d.series);

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
        granularity: report.meta.granularity ?? granularity,
      },
      total: d.total,
      byStatus: d.byStatus,
      completionRatePct: d.completionRatePct,
      cancellationRatePct: d.cancellationRatePct,
      extendedCount: d.extendedCount,
      series: seriesLimit.points,
    };

    const blocks: AiChatBlock[] = [
      {
        type: 'metric_cards',
        title: 'Turnos del período',
        metrics: [
          { key: 'total', label: 'Turnos', value: d.total, unit: 'count' },
          {
            key: 'completionRatePct',
            label: 'Completados',
            value: d.completionRatePct,
            unit: 'pct',
          },
          {
            key: 'cancellationRatePct',
            label: 'Cancelados',
            value: d.cancellationRatePct,
            unit: 'pct',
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
        title: 'Turnos por período',
        xAxis: { key: 'date', label: 'Fecha' },
        yAxis: { label: 'Turnos', unit: 'count' },
        series: [
          {
            name: 'Total',
            points: seriesLimit.points.map((point) => ({
              x: point.date,
              y: point.total,
            })),
          },
          {
            name: 'Completados',
            points: seriesLimit.points.map((point) => ({
              x: point.date,
              y: point.completed,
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
      summary: `Turnos del ${range.from} al ${range.to}: ${d.total}`,
      rowCount: seriesLimit.points.length,
      truncated: seriesLimit.truncated,
    });
  }
}
