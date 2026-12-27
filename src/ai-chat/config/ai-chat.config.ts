import { Injectable } from '@nestjs/common';
import { envs } from '../../common/configs/envs';

@Injectable()
export class AiChatConfig {
  readonly provider = envs.aiChatProvider;
  readonly apiKey: string | undefined = envs.aiChatApiKey;
  readonly baseUrl: string | undefined = envs.aiChatBaseUrl;
  readonly anthropicApiKey: string | undefined = envs.anthropicApiKey;
  readonly model: string = envs.aiChatModel;
  readonly maxOutputTokens: number = envs.aiChatMaxOutputTokens;
  readonly maxTotalOutputTokens: number = envs.aiChatMaxTotalOutputTokens;
  readonly maxIterations: number = envs.aiChatMaxIterations;
  readonly requestTimeoutMs: number = envs.aiChatRequestTimeoutMs;
  readonly providerTimeoutMs: number = envs.aiChatProviderTimeoutMs;
  readonly providerStreamIdleTimeoutMs: number =
    envs.aiChatProviderStreamIdleTimeoutMs;
  readonly providerMaxRetries: number = envs.aiChatProviderMaxRetries;
  readonly toolTimeoutMs: number = envs.aiChatToolTimeoutMs;
  readonly maxHistoryMessages: number = envs.aiChatMaxHistoryMessages;
  readonly maxActiveStreamsPerUser: number = envs.aiChatMaxActiveStreamsPerUser;
  readonly dailyBudgetTokensPerUser: number =
    envs.aiChatDailyBudgetTokensPerUser;
  readonly dailyBudgetRequestsPerUser: number =
    envs.aiChatDailyBudgetRequestsPerUser;
  readonly dailyBudgetTokensInstallation: number =
    envs.aiChatDailyBudgetTokensInstallation;
  readonly dailyBudgetRequestsInstallation: number =
    envs.aiChatDailyBudgetRequestsInstallation;
  readonly persistenceEnabled: boolean = envs.aiChatPersistenceEnabled;
  readonly conversationRetentionDays: number =
    envs.aiChatConversationRetentionDays;
  readonly auditRetentionDays: number = envs.aiChatAuditRetentionDays;
  readonly usageRetentionDays: number = envs.aiChatUsageRetentionDays;
  readonly debugPrompts: boolean = envs.aiChatDebugPrompts;
  readonly businessTimezone: string = envs.businessTimezone;
}
