import { Injectable } from '@nestjs/common';
import type { LlmToolDefinition } from '../llm/llm.types';
import { FindCustomersTool } from './definitions/find-customers.tool';
import { GetAppointmentsReportTool } from './definitions/get-appointments-report.tool';
import { GetCashCloseTool } from './definitions/get-cash-close.tool';
import { GetCustomersReportTool } from './definitions/get-customers-report.tool';
import { GetDemandHeatmapTool } from './definitions/get-demand-heatmap.tool';
import { GetEmployeePerformanceTool } from './definitions/get-employee-performance.tool';
import { GetInactiveCustomersTool } from './definitions/get-inactive-customers.tool';
import { GetRevenueTool } from './definitions/get-revenue.tool';
import { GetSummaryTool } from './definitions/get-summary.tool';
import { GetTopServicesTool } from './definitions/get-top-services.tool';
import { ListAppointmentsTool } from './definitions/list-appointments.tool';
import { ToolNotFoundError } from './tool.errors';
import type {
  AiChatTool,
  ToolContext,
  ToolExecutionResult,
} from './tool.types';

@Injectable()
export class ToolRegistry {
  private readonly tools: AiChatTool<unknown>[];
  private readonly byName: Map<string, AiChatTool<unknown>>;

  constructor(
    getSummary: GetSummaryTool,
    getRevenue: GetRevenueTool,
    getAppointmentsReport: GetAppointmentsReportTool,
    getDemandHeatmap: GetDemandHeatmapTool,
    getTopServices: GetTopServicesTool,
    getEmployeePerformance: GetEmployeePerformanceTool,
    getCustomersReport: GetCustomersReportTool,
    getInactiveCustomers: GetInactiveCustomersTool,
    listAppointments: ListAppointmentsTool,
    getCashClose: GetCashCloseTool,
    findCustomers: FindCustomersTool,
  ) {
    this.tools = [
      getSummary,
      getRevenue,
      getAppointmentsReport,
      getDemandHeatmap,
      getTopServices,
      getEmployeePerformance,
      getCustomersReport,
      getInactiveCustomers,
      listAppointments,
      getCashClose,
      findCustomers,
    ];

    this.byName = new Map();
    for (const tool of this.tools) {
      if (this.byName.has(tool.name)) {
        throw new Error(`Herramienta duplicada: ${tool.name}`);
      }
      this.byName.set(tool.name, tool);
    }
  }

  getAll(): AiChatTool<unknown>[] {
    return [...this.tools];
  }

  get(name: string): AiChatTool<unknown> {
    const tool = this.byName.get(name);
    if (!tool) throw new ToolNotFoundError(name);
    return tool;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  toLlmTools(): LlmToolDefinition[] {
    return this.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }));
  }

  async execute(
    name: string,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const tool = this.get(name);
    const parsed = tool.parseInput(rawInput);
    return tool.execute(parsed, ctx);
  }
}
