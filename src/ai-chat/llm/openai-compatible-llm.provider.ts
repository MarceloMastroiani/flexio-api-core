import { Injectable } from '@nestjs/common';
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';
import type {
  ChatCompletionAssistantMessageParam,
  ChatCompletionChunk,
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionToolMessageParam,
  ChatCompletionUserMessageParam,
} from 'openai/resources/chat/completions';
import { AiChatConfig } from '../config/ai-chat.config';
import type { LlmProvider } from './llm-provider.interface';
import {
  LlmProviderError,
  type LlmContentBlock,
  type LlmMessage,
  type LlmProviderName,
  type LlmStopReason,
  type LlmStreamEvent,
  type LlmStreamRequest,
  type LlmUsage,
  type OpenAiCompatibleProviderName,
} from './llm.types';

export const PROVIDER_API_KEY_ENV_NAMES: Record<LlmProviderName, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  gemini: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
};

export const OPENAI_COMPATIBLE_DEFAULT_BASE_URLS: Record<
  OpenAiCompatibleProviderName,
  string | undefined
> = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  deepseek: 'https://api.deepseek.com/v1',
};

export interface OpenAiUsageLike {
  prompt_tokens?: number | undefined;
  completion_tokens?: number | undefined;
  prompt_tokens_details?: { cached_tokens?: number | undefined } | undefined;
  prompt_cache_hit_tokens?: number | undefined;
}

export function isOpenAiCompatibleProvider(
  provider: LlmProviderName,
): provider is OpenAiCompatibleProviderName {
  return provider !== 'anthropic';
}

export function mapOpenAiFinishReason(
  reason: string | null | undefined,
  hasToolCalls = false,
): LlmStopReason {
  if (reason === 'length') return 'max_tokens';
  if (reason === 'tool_calls' || reason === 'function_call') return 'tool_use';
  if (hasToolCalls) return 'tool_use';
  if (reason === 'stop') return 'end_turn';
  return 'other';
}

export function mapOpenAiUsage(
  usage: OpenAiUsageLike | null | undefined,
): LlmUsage {
  const cachedTokens =
    usage?.prompt_tokens_details?.cached_tokens ??
    usage?.prompt_cache_hit_tokens;
  return {
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    ...(typeof cachedTokens === 'number'
      ? { cacheReadInputTokens: cachedTokens }
      : {}),
  };
}

function parseToolArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function toOpenAiMessages(
  messages: LlmMessage[],
  system: string,
): ChatCompletionMessageParam[] {
  const result: ChatCompletionMessageParam[] = [
    { role: 'system', content: system },
  ];

  for (const message of messages) {
    if (message.role === 'assistant') {
      const text = message.content
        .filter(
          (block): block is Extract<LlmContentBlock, { type: 'text' }> =>
            block.type === 'text',
        )
        .map((block) => block.text)
        .join('');
      const toolCalls: NonNullable<
        ChatCompletionAssistantMessageParam['tool_calls']
      > = message.content
        .filter(
          (block): block is Extract<LlmContentBlock, { type: 'tool_use' }> =>
            block.type === 'tool_use',
        )
        .map((block) => ({
          id: block.id,
          type: 'function' as const,
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input),
          },
        }));
      result.push({
        role: 'assistant',
        content: text.length > 0 ? text : null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
      continue;
    }

    const toolResults = message.content.filter(
      (block): block is Extract<LlmContentBlock, { type: 'tool_result' }> =>
        block.type === 'tool_result',
    );
    for (const toolResult of toolResults) {
      const toolMessage: ChatCompletionToolMessageParam = {
        role: 'tool',
        tool_call_id: toolResult.toolUseId,
        content: toolResult.content,
      };
      result.push(toolMessage);
    }

    const text = message.content
      .filter(
        (block): block is Extract<LlmContentBlock, { type: 'text' }> =>
          block.type === 'text',
      )
      .map((block) => block.text)
      .join('');
    if (text.length > 0 || toolResults.length === 0) {
      const userMessage: ChatCompletionUserMessageParam = {
        role: 'user',
        content: text,
      };
      result.push(userMessage);
    }
  }

  return result;
}

export function toOpenAiTools(
  tools: LlmStreamRequest['tools'],
): ChatCompletionTool[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

export function mapOpenAiError(error: unknown): LlmProviderError {
  if (error instanceof LlmProviderError) return error;
  if (error instanceof APIUserAbortError) {
    return new LlmProviderError('ABORTED', 'Consulta cancelada');
  }
  if (
    error instanceof RateLimitError ||
    (error instanceof APIError && error.status === 429)
  ) {
    return new LlmProviderError(
      'PROVIDER_RATE_LIMITED',
      'El proveedor está limitando las consultas',
      true,
    );
  }
  if (
    error instanceof AuthenticationError ||
    error instanceof PermissionDeniedError ||
    (error instanceof APIError &&
      (error.status === 401 || error.status === 403))
  ) {
    return new LlmProviderError(
      'PROVIDER_AUTH_ERROR',
      'Error de autenticación con el proveedor',
    );
  }
  if (
    error instanceof APIConnectionTimeoutError ||
    (error instanceof APIError && error.status === 408)
  ) {
    return new LlmProviderError(
      'PROVIDER_TIMEOUT',
      'El proveedor tardó demasiado en responder',
      true,
    );
  }
  if (
    error instanceof APIConnectionError ||
    error instanceof InternalServerError ||
    (error instanceof APIError &&
      typeof error.status === 'number' &&
      error.status >= 500)
  ) {
    return new LlmProviderError(
      'PROVIDER_UNAVAILABLE',
      'No se pudo contactar al proveedor de IA',
      true,
    );
  }
  if (error instanceof APIError) {
    return new LlmProviderError(
      'PROVIDER_ERROR',
      'El proveedor rechazó la consulta',
    );
  }
  return new LlmProviderError(
    'PROVIDER_UNAVAILABLE',
    'No se pudo contactar al proveedor de IA',
    true,
  );
}

interface PendingToolCall {
  id?: string | undefined;
  name: string;
  arguments: string;
}

@Injectable()
export class OpenAiCompatibleLlmProvider implements LlmProvider {
  readonly name: OpenAiCompatibleProviderName;
  readonly model: string;
  private readonly client: OpenAI;
  private readonly streamIdleTimeoutMs: number;

  constructor(config: AiChatConfig) {
    const provider = config.provider;
    if (!isOpenAiCompatibleProvider(provider)) {
      throw new Error(
        `Proveedor LLM no compatible con OpenAI: ${String(provider)}`,
      );
    }
    const apiKey = config.apiKey;
    if (!apiKey) {
      throw new Error(
        `${PROVIDER_API_KEY_ENV_NAMES[provider]} es requerida cuando AI_CHAT_ENABLED=true`,
      );
    }
    this.name = provider;
    this.model = config.model;
    this.streamIdleTimeoutMs = config.providerStreamIdleTimeoutMs;
    const baseURL =
      config.baseUrl ?? OPENAI_COMPATIBLE_DEFAULT_BASE_URLS[provider];
    this.client = new OpenAI({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      maxRetries: config.providerMaxRetries,
      timeout: config.providerTimeoutMs,
    });
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    if (request.signal.aborted) {
      throw new LlmProviderError('ABORTED', 'Consulta cancelada');
    }

    const controller = new AbortController();
    let timedOut = false;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;

    const clearIdleTimer = () => {
      if (idleTimer !== undefined) {
        clearTimeout(idleTimer);
        idleTimer = undefined;
      }
    };
    const armIdleTimer = () => {
      clearIdleTimer();
      if (this.streamIdleTimeoutMs > 0) {
        idleTimer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, this.streamIdleTimeoutMs);
      }
    };
    const onAbort = () => controller.abort();
    request.signal.addEventListener('abort', onAbort, { once: true });

    try {
      const stream = await this.client.chat.completions.create(
        {
          model: this.model,
          max_tokens: request.maxOutputTokens,
          messages: toOpenAiMessages(request.messages, request.system),
          ...(request.tools.length > 0
            ? { tools: toOpenAiTools(request.tools) }
            : {}),
          stream: true,
          stream_options: { include_usage: true },
        },
        { signal: controller.signal },
      );

      let finishReason: string | null | undefined;
      let text = '';
      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
      const pendingToolCalls = new Map<number, PendingToolCall>();

      armIdleTimer();
      for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
        armIdleTimer();
        if (chunk.usage) {
          usage = mapOpenAiUsage(chunk.usage);
        }
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta;
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          text += delta.content;
          yield { type: 'text_delta', text: delta.content };
        }
        if (delta.tool_calls) {
          for (const toolCall of delta.tool_calls) {
            const index =
              typeof toolCall.index === 'number'
                ? toolCall.index
                : pendingToolCalls.size;
            const current = pendingToolCalls.get(index) ?? {
              name: '',
              arguments: '',
            };
            if (toolCall.id) current.id = toolCall.id;
            if (toolCall.function?.name) {
              current.name += toolCall.function.name;
            }
            if (toolCall.function?.arguments) {
              current.arguments += toolCall.function.arguments;
            }
            pendingToolCalls.set(index, current);
          }
        }
        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }
      }
      clearIdleTimer();

      if (timedOut) {
        throw new LlmProviderError(
          'PROVIDER_TIMEOUT',
          'El proveedor tardó demasiado en responder',
          true,
        );
      }
      if (request.signal.aborted) {
        throw new LlmProviderError('ABORTED', 'Consulta cancelada');
      }

      const content: LlmContentBlock[] = [];
      if (text.length > 0) {
        content.push({ type: 'text', text });
      }
      const sortedToolCalls = Array.from(pendingToolCalls.entries()).sort(
        ([a], [b]) => a - b,
      );
      for (const [index, toolCall] of sortedToolCalls) {
        content.push({
          type: 'tool_use',
          id: toolCall.id ?? `call_${index}`,
          name: toolCall.name,
          input: parseToolArguments(toolCall.arguments),
        });
      }

      yield {
        type: 'message_complete',
        stopReason: mapOpenAiFinishReason(
          finishReason,
          sortedToolCalls.length > 0,
        ),
        content,
        usage,
      };
    } catch (error) {
      if (error instanceof LlmProviderError) throw error;
      if (timedOut) {
        throw new LlmProviderError(
          'PROVIDER_TIMEOUT',
          'El proveedor tardó demasiado en responder',
          true,
        );
      }
      if (
        request.signal.aborted ||
        controller.signal.aborted ||
        error instanceof APIUserAbortError
      ) {
        throw new LlmProviderError('ABORTED', 'Consulta cancelada');
      }
      throw mapOpenAiError(error);
    } finally {
      clearIdleTimer();
      request.signal.removeEventListener('abort', onAbort);
    }
  }
}
