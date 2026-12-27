import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { CashModule } from '../cash/cash.module';
import { CustomersModule } from '../customers/customers.module';
import { EmployeesModule } from '../employees/employees.module';
import { ReportsModule } from '../reports/reports.module';
import { ServicesModule } from '../services/services.module';
import { AiChatController } from './ai-chat.controller';
import { AiChatOrchestrator } from './ai-chat.orchestrator';
import { AiChatRepository } from './ai-chat.repository';
import { AiChatService } from './ai-chat.service';
import { AiChatConfig } from './config/ai-chat.config';
import { createLlmProvider } from './llm/llm-provider.factory';
import { LLM_PROVIDER } from './llm/llm-provider.token';
import { FindCustomersTool } from './tools/definitions/find-customers.tool';
import { GetAppointmentsReportTool } from './tools/definitions/get-appointments-report.tool';
import { GetCashCloseTool } from './tools/definitions/get-cash-close.tool';
import { GetCustomersReportTool } from './tools/definitions/get-customers-report.tool';
import { GetDemandHeatmapTool } from './tools/definitions/get-demand-heatmap.tool';
import { GetEmployeePerformanceTool } from './tools/definitions/get-employee-performance.tool';
import { GetInactiveCustomersTool } from './tools/definitions/get-inactive-customers.tool';
import { GetRevenueTool } from './tools/definitions/get-revenue.tool';
import { GetSummaryTool } from './tools/definitions/get-summary.tool';
import { GetTopServicesTool } from './tools/definitions/get-top-services.tool';
import { ListAppointmentsTool } from './tools/definitions/list-appointments.tool';
import { ToolRegistry } from './tools/tool.registry';

@Module({
  imports: [
    ReportsModule,
    AppointmentsModule,
    CashModule,
    CustomersModule,
    EmployeesModule,
    ServicesModule,
  ],
  controllers: [AiChatController],
  providers: [
    AiChatConfig,
    AiChatRepository,
    AiChatOrchestrator,
    AiChatService,
    {
      provide: LLM_PROVIDER,
      useFactory: createLlmProvider,
      inject: [AiChatConfig],
    },
    GetSummaryTool,
    GetRevenueTool,
    GetAppointmentsReportTool,
    GetDemandHeatmapTool,
    GetTopServicesTool,
    GetEmployeePerformanceTool,
    GetCustomersReportTool,
    GetInactiveCustomersTool,
    ListAppointmentsTool,
    GetCashCloseTool,
    FindCustomersTool,
    ToolRegistry,
  ],
  exports: [AiChatService],
})
export class AiChatModule {}
