export type LlmProviderName =
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'gemini'
  | 'deepseek';

export type OpenAiCompatibleProviderName = Exclude<
  LlmProviderName,
  'anthropic'
>;

export type LlmStopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'other';

export type LlmContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'tool_use';
      id: string;
      name: string;
      input: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      toolUseId: string;
      content: string;
      isError?: boolean | undefined;
    };

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: LlmContentBlock[];
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number | undefined;
  cacheCreationInputTokens?: number | undefined;
}

export type LlmStreamEvent =
  | { type: 'text_delta'; text: string }
  | {
      type: 'message_complete';
      stopReason: LlmStopReason;
      content: LlmContentBlock[];
      usage: LlmUsage;
    };

export interface LlmStreamMetadata {
  userId: string;
  conversationId: string;
  requestId: string;
}

export interface LlmStreamRequest {
  system: string;
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  maxOutputTokens: number;
  signal: AbortSignal;
  metadata: LlmStreamMetadata;
}

export type LlmProviderErrorCode =
  | 'ABORTED'
  | 'PROVIDER_RATE_LIMITED'
  | 'PROVIDER_AUTH_ERROR'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_ERROR';

export class LlmProviderError extends Error {
  constructor(
    public readonly code: LlmProviderErrorCode,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'LlmProviderError';
  }
}
