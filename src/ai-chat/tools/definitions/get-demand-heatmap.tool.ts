import { Injectable } from '@nestjs/common';
import { AppointmentsReportService } from '../../../reports/services/appointments-report.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import { assertAllowedKeys, expectObject } from '../helpers/input.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetDemandHeatmapInput {
  from?: unknown;
  to?: unknown;
}

@Injectable()
export class GetDemandHeatmapTool implements AiChatTool<GetDemandHeatmapInput> {
  readonly name = 'get_demand_heatmap';
  readonly label = 'Consultando mapa de demanda';
  readonly description =
    'Mapa de calor de demanda: turnos por día de semana (1=lunes..7=domingo) y hora (0..23), más el horario más ocupado.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    },
  };

  constructor(
    private readonly appointmentsReportService: AppointmentsReportService,
  ) {}

  parseInput(raw: unknown): GetDemandHeatmapInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to']);
    return { from: input.from, to: input.to };
  }

  async execute(
    input: GetDemandHeatmapInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const report = await this.appointmentsReportService.getHeatmap({
      from: range.from,
      to: range.to,
    });
    const d = report.data;

    const cells: { weekday: number; hour: number; count: number }[] = [];
    for (let weekdayIndex = 0; weekdayIndex < 7; weekdayIndex++) {
      for (let hour = 0; hour < 24; hour++) {
        const count = d.matrix[weekdayIndex]?.[hour] ?? 0;
        if (count > 0) {
          cells.push({ weekday: weekdayIndex + 1, hour, count });
        }
      }
    }

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
      busiestSlot: d.busiestSlot,
      cells,
      matrix: d.matrix,
    };

    const block: AiChatBlock = {
      type: 'heatmap',
      title: 'Demanda por día y hora',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      hours: Array.from({ length: 24 }, (_, hour) => hour),
      cells,
      busiestSlot: d.busiestSlot,
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
    };

    return finalizeToolResult({
      data,
      blocks: [block],
      summary: `Demanda del ${range.from} al ${range.to}`,
      rowCount: cells.length,
    });
  }
}
