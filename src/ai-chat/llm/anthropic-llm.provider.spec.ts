/* eslint-disable @typescript-eslint/require-await, require-yield */
import {
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { AiChatConfig } from '../config/ai-chat.config';
import {
  AnthropicLlmProvider,
  fromAnthropicContent,
  mapStopReason,
  mapUsage,
  toAnthropicMessages,
} from './anthropic-llm.provider';
import { LlmProviderError, type LlmStreamRequest } from './llm.types';

function makeConfig(overrides: Record<string, unknown> = {}): AiChatConfig {
  return {
    model: 'claude-test',
    anthropicApiKey: 'sk-test-fake-1234567890',
    providerMaxRetries: 0,
    providerTimeoutMs: 1000,
    providerStreamIdleTimeoutMs: 1000,
    ...overrides,
  } as unknown as AiChatConfig;
}

function makeRequest(signal = new AbortController().signal): LlmStreamRequest {
  return {
    system: 'system',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Hola' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Consulto' },
          { type: 'tool_use', id: 't1', name: 'get_summary', input: { a: 1 } },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            toolUseId: 't1',
            content: '{"ok":true}',
            isError: false,
          },
        ],
      },
    ],
    tools: [
      {
        name: 'get_summary',
        description: 'Resumen',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
    maxOutputTokens: 500,
    signal,
    metadata: { userId: 'u1', conversationId: 'c1', requestId: 'r1' },
  };
}

function fakeStream(
  events: unknown[],
  finalMessage: unknown,
  onAbort?: () => void,
) {
  return {
    controller: { abort: vi.fn(onAbort) },
    async *[Symbol.asyncIterator]() {
      for (const event of events) yield event;
    },
    finalMessage: vi.fn().mockResolvedValue(finalMessage),
  };
}

describe('AnthropicLlmProvider helpers', () => {
  it('mapea stop reasons, usage, contenido y mensajes', () => {
    expect(mapStopReason('end_turn')).toBe('end_turn');
    expect(mapStopReason('tool_use')).toBe('tool_use');
    expect(mapStopReason('max_tokens')).toBe('max_tokens');
    expect(mapStopReason('stop_sequence')).toBe('other');
    expect(mapStopReason(null)).toBe('other');

    expect(
      mapUsage({
        input_tokens: 10,
        output_tokens: 5,
        cache_read_input_tokens: 2,
        cache_creation_input_tokens: 3,
      } as never),
    ).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      cacheReadInputTokens: 2,
      cacheCreationInputTokens: 3,
    });
    expect(mapUsage({ input_tokens: 1, output_tokens: 2 } as never)).toEqual({
      inputTokens: 1,
      outputTokens: 2,
    });

    expect(
      fromAnthropicContent([
        { type: 'text', text: 'hola' } as never,
        {
          type: 'tool_use',
          id: 't1',
          name: 'tool',
          input: { x: 1 },
        } as never,
        { type: 'thinking', thinking: '...' } as never,
      ]),
    ).toEqual([
      { type: 'text', text: 'hola' },
      { type: 'tool_use', id: 't1', name: 'tool', input: { x: 1 } },
    ]);

    const messages = toAnthropicMessages(makeRequest().messages);
    expect(messages[0]).toEqual({
      role: 'user',
      content: [{ type: 'text', text: 'Hola' }],
    });
    expect(messages[1]?.content[1]).toMatchObject({
      type: 'tool_use',
      id: 't1',
    });
    expect(messages[2]?.content[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 't1',
      is_error: false,
    });
  });
});

describe('AnthropicLlmProvider', () => {
  it('falla claro si falta API key y no toca la red', () => {
    expect(
      () =>
        new AnthropicLlmProvider(makeConfig({ anthropicApiKey: undefined })),
    ).toThrow(/ANTHROPIC_API_KEY/);
  });

  it('streamea text_delta y message_complete usando el SDK mockeado', async () => {
    const provider = new AnthropicLlmProvider(makeConfig());
    const stream = fakeStream(
      [
        {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'Hola ' },
        },
        { type: 'content_block_delta', delta: { type: 'input_json_delta' } },
        {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'mundo' },
        },
      ],
      {
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Hola mundo' }],
        usage: { input_tokens: 12, output_tokens: 4 },
      },
    );
    const streamSpy = vi.fn().mockReturnValue(stream);
    (
      provider as unknown as {
        client: { messages: { stream: typeof streamSpy } };
      }
    ).client = { messages: { stream: streamSpy } };

    const events: unknown[] = [];
    for await (const event of provider.stream(makeRequest())) {
      events.push(event);
    }

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'claude-test',
        max_tokens: 500,
        system: 'system',
      }),
    );
    expect(events).toEqual([
      { type: 'text_delta', text: 'Hola ' },
      { type: 'text_delta', text: 'mundo' },
      {
        type: 'message_complete',
        stopReason: 'end_turn',
        content: [{ type: 'text', text: 'Hola mundo' }],
        usage: { inputTokens: 12, outputTokens: 4 },
      },
    ]);
  });

  it('no llama al SDK si la señal ya está abortada', async () => {
    const provider = new AnthropicLlmProvider(makeConfig());
    const streamSpy = vi.fn();
    (
      provider as unknown as {
        client: { messages: { stream: typeof streamSpy } };
      }
    ).client = { messages: { stream: streamSpy } };
    const controller = new AbortController();
    controller.abort();

    const iterate = async () => {
      for await (const _ of provider.stream(makeRequest(controller.signal))) {
        // vacío
      }
    };
    await expect(iterate()).rejects.toMatchObject({ code: 'ABORTED' });
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it('aborta el stream del SDK al cancelar la señal', async () => {
    const provider = new AnthropicLlmProvider(makeConfig());
    const controller = new AbortController();
    let rejectNext: ((error: unknown) => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      rejectNext = reject;
    });
    let yieldCount = 0;
    const sdkStream = {
      controller: {
        abort: vi.fn(() => {
          rejectNext?.(new APIUserAbortError());
        }),
      },
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'Hola' },
        };
        yieldCount += 1;
        if (yieldCount === 1) {
          await aborted;
        }
      },
      finalMessage: vi.fn(),
    };
    (
      provider as unknown as { client: { messages: { stream: () => unknown } } }
    ).client = {
      messages: { stream: () => sdkStream },
    };

    const iterator = provider
      .stream(makeRequest(controller.signal))
      [Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toEqual({
      done: false,
      value: { type: 'text_delta', text: 'Hola' },
    });
    const nextPromise = iterator.next();
    controller.abort();
    await expect(nextPromise).rejects.toMatchObject({ code: 'ABORTED' });
    expect(sdkStream.controller.abort).toHaveBeenCalled();
  });

  it.each([
    [Object.create(RateLimitError.prototype), 'PROVIDER_RATE_LIMITED', true],
    [
      Object.create(AuthenticationError.prototype),
      'PROVIDER_AUTH_ERROR',
      false,
    ],
    [
      Object.create(APIConnectionTimeoutError.prototype),
      'PROVIDER_TIMEOUT',
      true,
    ],
    [new Error('boom'), 'PROVIDER_UNAVAILABLE', true],
  ])(
    'mapea errores del SDK a LlmProviderError (%s)',
    async (error, code, retryable) => {
      const provider = new AnthropicLlmProvider(makeConfig());
      (
        provider as unknown as {
          client: { messages: { stream: () => unknown } };
        }
      ).client = {
        messages: {
          stream: () => ({
            controller: { abort: vi.fn() },
            async *[Symbol.asyncIterator]() {
              throw error;
            },
            finalMessage: vi.fn(),
          }),
        },
      };

      const iterate = async () => {
        for await (const _ of provider.stream(makeRequest())) {
          // vacío
        }
      };
      await expect(iterate()).rejects.toMatchObject({
        code,
        retryable,
      });
      await expect(iterate()).rejects.toBeInstanceOf(LlmProviderError);
    },
  );
});
