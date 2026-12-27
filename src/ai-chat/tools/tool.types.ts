import type { AuthenticatedUser } from '../../common/types/authenticated-user';
import type { AiChatBlock } from '../dto/ai-chat-sse-event.type';

export interface ToolContext {
  user: AuthenticatedUser;
  timezone: string;
  now: Date;
  signal: AbortSignal;
  requestId: string;
  conversationId: string;
  scope: { role: 'ADMIN'; employeeId?: string };
}

export interface ToolExecutionResult {
  data: unknown;
  blocks?: AiChatBlock[];
  summary: string;
  rowCount?: number;
  bytes: number;
  truncated: boolean;
}

export interface AiChatTool<TInput = Record<string, unknown>> {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  parseInput(raw: unknown): TInput;
  execute(input: TInput, ctx: ToolContext): Promise<ToolExecutionResult>;
}
