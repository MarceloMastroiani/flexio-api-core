import { Injectable } from '@nestjs/common';
import { EmployeesReportService } from '../../../reports/services/employees-report.service';
import type { AiChatBlock } from '../../dto/ai-chat-sse-event.type';
import { resolveToolRange } from '../helpers/date-input.helper';
import { assertAllowedKeys, expectObject } from '../helpers/input.helper';
import { finalizeToolResult } from '../helpers/result-budget.helper';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from '../tool.types';

interface GetEmployeePerformanceInput {
  from?: unknown;
  to?: unknown;
}

const MAX_EMPLOYEES = 20;

@Injectable()
export class GetEmployeePerformanceTool implements AiChatTool<GetEmployeePerformanceInput> {
  readonly name = 'get_employee_performance';
  readonly label = 'Consultando desempeño por empleado';
  readonly description =
    'Desempeño por empleado: turnos totales/completados/cancelados, ingresos, turnos extendidos, slots extendidos y ocupación.';
  readonly inputSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    },
  };

  constructor(
    private readonly employeesReportService: EmployeesReportService,
  ) {}

  parseInput(raw: unknown): GetEmployeePerformanceInput {
    const input = expectObject(raw);
    assertAllowedKeys(input, ['from', 'to']);
    return { from: input.from, to: input.to };
  }

  async execute(
    input: GetEmployeePerformanceInput,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const range = resolveToolRange(input, {
      timezone: ctx.timezone,
      now: ctx.now,
      maxDays: 366,
      defaultDays: 30,
    });
    const report = await this.employeesReportService.getReport({
      from: range.from,
      to: range.to,
    });
    const truncated = report.data.employees.length > MAX_EMPLOYEES;
    const employees = report.data.employees
      .slice(0, MAX_EMPLOYEES)
      .map((employee) => ({
        employeeId: employee.employeeId,
        name: employee.name,
        appointments: {
          total: employee.appointments.total,
          completed: employee.appointments.completed,
          cancelled: employee.appointments.cancelled,
        },
        revenue: employee.revenue,
        extendedAppointments: employee.extendedAppointments,
        extendedSlotsTotal: employee.extendedSlotsTotal,
        occupancyPct: employee.occupancyPct,
      }));

    const data = {
      meta: {
        from: report.meta.from,
        to: report.meta.to,
        timezone: report.meta.timezone,
      },
      occupancyPct: report.data.occupancyPct,
      employees,
    };

    const block: AiChatBlock = {
      type: 'table',
      title: 'Desempeño por empleado',
      columns: [
        { key: 'name', label: 'Empleado', format: 'text' },
        { key: 'total', label: 'Turnos', format: 'number' },
        { key: 'completed', label: 'Completados', format: 'number' },
        { key: 'revenue', label: 'Ingresos', format: 'ARS' },
        { key: 'occupancyPct', label: 'Ocupación', format: 'pct' },
      ],
      rows: employees.map((employee) => ({
        name: employee.name,
        total: employee.appointments.total,
        completed: employee.appointments.completed,
        revenue: employee.revenue,
        occupancyPct: employee.occupancyPct,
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
      summary: `Desempeño de ${employees.length} empleados del ${range.from} al ${range.to}`,
      rowCount: employees.length,
      truncated,
    });
  }
}
