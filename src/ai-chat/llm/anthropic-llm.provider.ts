import { Injectable } from '@nestjs/common';
import Anthropic, {
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  OverloadedError,
  PermissionDeniedError,
  RateLimitError,
  RequestTimeoutError,
} from '@anthropic-ai/sdk';
import type {
  ContentBlock,
  ContentBlockParam,
  MessageParam,
  Tool,
  Usage,
} from '@anthropic-ai/sdk/resources/messages';
import { AiChatConfig } from '../config/ai-chat.config';
import type { LlmProvider } from './llm-provider.interface';
import {
  LlmProviderError,
  type LlmContentBlock,
  type LlmMessage,
  type LlmStopReason,
  type LlmStreamEvent,
  type LlmStreamRequest,
  type LlmUsage,
} from './llm.types';

export function mapStopReason(reason: string | null): LlmStopReason {
  if (reason === 'end_turn') return 'end_turn';
  if (reason === 'tool_use') return 'tool_use';
  if (reason === 'max_tokens') return 'max_tokens';
  return 'other';
}

export function mapUsage(usage: Usage): LlmUsage {
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    ...(usage.cache_read_input_tokens != null
      ? { cacheReadInputTokens: usage.cache_read_input_tokens }
      : {}),
    ...(usage.cache_creation_input_tokens != null
      ? { cacheCreationInputTokens: usage.cache_creation_input_tokens }
      : {}),
  };
}

export function fromAnthropicContent(
  content: ContentBlock[],
): LlmContentBlock[] {
  const blocks: LlmContentBlock[] = [];
  for (const block of content) {
    if (block.type === 'text') {
      blocks.push({ type: 'text', text: block.text });
    } else if (block.type === 'tool_use') {
      blocks.push({
        type: 'tool_use',
        id: block.id,
        name: block.name,
        input:
          block.input && typeof block.input === 'object'
            ? (block.input as Record<string, unknown>)
            : {},
      });
    }
  }
  return blocks;
}

function toAnthropicContentBlock(block: LlmContentBlock): ContentBlockParam {
  if (block.type === 'text') {
    return { type: 'text', text: block.text };
  }
  if (block.type === 'tool_use') {
    return {
      type: 'tool_use',
      id: block.id,
      name: block.name,
      input: block.input,
    };
  }
  return {
    type: 'tool_result',
    tool_use_id: block.toolUseId,
    content: block.content,
    ...(block.isError !== undefined ? { is_error: block.isError } : {}),
  };
}

export function toAnthropicMessages(messages: LlmMessage[]): MessageParam[] {
  return messages.map((message) => ({
    role: message.role,
    content: message.content.map(toAnthropicContentBlock),
  }));
}

function toAnthropicTools(tools: LlmStreamRequest['tools']): Tool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Tool.InputSchema,
  }));
}

@Injectable()
export class AnthropicLlmProvider implements LlmProvider {
  readonly name = 'anthropic';
  readonly model: string;
  private readonly client: Anthropic;

  constructor(config: AiChatConfig) {
    this.model = config.model;
    const apiKey = config.apiKey ?? config.anthropicApiKey;
    if (!apiKey) {
      throw new Error(
        'ANTHROPIC_API_KEY es requerida cuando AI_CHAT_ENABLED=true',
      );
    }
    this.client = new Anthropic({
      apiKey,
      ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
      maxRetries: config.providerMaxRetries,
      timeout: config.providerTimeoutMs,
      streamIdleTimeout: config.providerStreamIdleTimeoutMs,
    });
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    if (request.signal.aborted) {
      throw new LlmProviderError('ABORTED', 'Consulta cancelada');
    }

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: request.maxOutputTokens,
      system: request.system,
      messages: toAnthropicMessages(request.messages),
      ...(request.tools.length > 0
        ? { tools: toAnthropicTools(request.tools) }
        : {}),
    });

    const onAbort = () => stream.controller.abort();
    request.signal.addEventListener('abort', onAbort, { once: true });

    try {
      for await (const event of stream) {
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta'
        ) {
          yield { type: 'text_delta', text: event.delta.text };
        }
      }

      const finalMessage = await stream.finalMessage();
      yield {
        type: 'message_complete',
        stopReason: mapStopReason(finalMessage.stop_reason),
        content: fromAnthropicContent(finalMessage.content),
        usage: mapUsage(finalMessage.usage),
      };
    } catch (error) {
      if (error instanceof LlmProviderError) throw error;
      if (request.signal.aborted || error instanceof APIUserAbortError) {
        throw new LlmProviderError('ABORTED', 'Consulta cancelada');
      }
      if (error instanceof RateLimitError || error instanceof OverloadedError) {
        throw new LlmProviderError(
          'PROVIDER_RATE_LIMITED',
          'El proveedor está limitando las consultas',
          true,
        );
      }
      if (
        error instanceof AuthenticationError ||
        error instanceof PermissionDeniedError
      ) {
        throw new LlmProviderError(
          'PROVIDER_AUTH_ERROR',
          'Error de autenticación con el proveedor',
        );
      }
      if (
        error instanceof APIConnectionTimeoutError ||
        error instanceof RequestTimeoutError
      ) {
        throw new LlmProviderError(
          'PROVIDER_TIMEOUT',
          'El proveedor tardó demasiado en responder',
          true,
        );
      }
      if (error instanceof Anthropic.APIError || error instanceof Error) {
        throw new LlmProviderError(
          'PROVIDER_UNAVAILABLE',
          'No se pudo contactar al proveedor de IA',
          true,
        );
      }
      throw new LlmProviderError(
        'PROVIDER_ERROR',
        'Error inesperado del proveedor de IA',
      );
    } finally {
      request.signal.removeEventListener('abort', onAbort);
    }
  }
}
