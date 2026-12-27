/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment */
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';
import { describe, expect, it, vi } from 'vitest';
import type { AiChatConfig } from '../config/ai-chat.config';
import {
  LlmProviderError,
  type LlmStreamRequest,
  type OpenAiCompatibleProviderName,
} from './llm.types';
import {
  OPENAI_COMPATIBLE_DEFAULT_BASE_URLS,
  OpenAiCompatibleLlmProvider,
  mapOpenAiError,
  mapOpenAiFinishReason,
  mapOpenAiUsage,
  toOpenAiMessages,
  toOpenAiTools,
} from './openai-compatible-llm.provider';

function makeConfig(overrides: Record<string, unknown> = {}): AiChatConfig {
  return {
    provider: 'openai',
    apiKey: 'sk-test-fake-1234567890abcdef',
    baseUrl: undefined,
    model: 'gpt-test',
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

function fakeStream(chunks: unknown[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk;
    },
  };
}

function setClient(
  provider: OpenAiCompatibleLlmProvider,
  create: ReturnType<typeof vi.fn>,
) {
  (
    provider as unknown as {
      client: { chat: { completions: { create: typeof create } } };
    }
  ).client = { chat: { completions: { create } } };
}

describe('OpenAiCompatibleLlmProvider helpers', () => {
  it('mapea finish reasons y usage', () => {
    expect(mapOpenAiFinishReason('stop')).toBe('end_turn');
    expect(mapOpenAiFinishReason('tool_calls')).toBe('tool_use');
    expect(mapOpenAiFinishReason('function_call')).toBe('tool_use');
    expect(mapOpenAiFinishReason('length')).toBe('max_tokens');
    expect(mapOpenAiFinishReason('content_filter')).toBe('other');
    expect(mapOpenAiFinishReason(null)).toBe('other');
    expect(mapOpenAiFinishReason(undefined, true)).toBe('tool_use');
    expect(mapOpenAiFinishReason('stop', true)).toBe('tool_use');
    expect(mapOpenAiFinishReason('length', true)).toBe('max_tokens');

    expect(
      mapOpenAiUsage({
        prompt_tokens: 10,
        completion_tokens: 5,
        prompt_tokens_details: { cached_tokens: 2 },
      }),
    ).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      cacheReadInputTokens: 2,
    });
    expect(mapOpenAiUsage({ prompt_tokens: 7, completion_tokens: 3 })).toEqual({
      inputTokens: 7,
      outputTokens: 3,
    });
    expect(
      mapOpenAiUsage({
        prompt_tokens: 4,
        completion_tokens: 1,
        prompt_cache_hit_tokens: 2,
      }),
    ).toMatchObject({ cacheReadInputTokens: 2 });
    expect(mapOpenAiUsage(null)).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it('convierte mensajes, tool calls, tool results y tools al formato OpenAI', () => {
    const messages = toOpenAiMessages(makeRequest().messages, 'instrucciones');
    expect(messages[0]).toEqual({
      role: 'system',
      content: 'instrucciones',
    });
    expect(messages[1]).toEqual({
      role: 'user',
      content: 'Hola',
    });
    expect(messages[2]).toEqual({
      role: 'assistant',
      content: 'Consulto',
      tool_calls: [
        {
          id: 't1',
          type: 'function',
          function: { name: 'get_summary', arguments: '{"a":1}' },
        },
      ],
    });
    expect(messages[3]).toEqual({
      role: 'tool',
      tool_call_id: 't1',
      content: '{"ok":true}',
    });

    const toolOnly = toOpenAiMessages(
      [
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 't2', name: 'get_revenue', input: {} },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', toolUseId: 't2', content: 'ok' },
            { type: 'text', text: 'seguí' },
          ],
        },
      ],
      'sys',
    );
    expect(toolOnly[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 't2',
          type: 'function',
          function: { name: 'get_revenue', arguments: '{}' },
        },
      ],
    });
    expect(toolOnly[2]).toEqual({
      role: 'tool',
      tool_call_id: 't2',
      content: 'ok',
    });
    expect(toolOnly[3]).toEqual({ role: 'user', content: 'seguí' });

    expect(toOpenAiTools(makeRequest().tools)).toEqual([
      {
        type: 'function',
        function: {
          name: 'get_summary',
          description: 'Resumen',
          parameters: { type: 'object', properties: {} },
        },
      },
    ]);
  });

  it('mapea errores del SDK a LlmProviderError con códigos propios', () => {
    expect(
      mapOpenAiError(Object.create(RateLimitError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_RATE_LIMITED', retryable: true });
    expect(
      mapOpenAiError(Object.create(AuthenticationError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_AUTH_ERROR', retryable: false });
    expect(
      mapOpenAiError(Object.create(PermissionDeniedError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_AUTH_ERROR' });
    expect(
      mapOpenAiError(Object.create(APIConnectionTimeoutError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_TIMEOUT', retryable: true });
    expect(
      mapOpenAiError(Object.create(APIConnectionError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: true });
    expect(
      mapOpenAiError(Object.create(InternalServerError.prototype)),
    ).toMatchObject({ code: 'PROVIDER_UNAVAILABLE', retryable: true });
    expect(
      mapOpenAiError(
        Object.assign(Object.create(BadRequestError.prototype), {
          status: 400,
        }),
      ),
    ).toMatchObject({ code: 'PROVIDER_ERROR', retryable: false });
    expect(
      mapOpenAiError(Object.create(APIUserAbortError.prototype)),
    ).toMatchObject({
      code: 'ABORTED',
    });
    expect(mapOpenAiError(new Error('boom'))).toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
      retryable: true,
    });
    const original = new LlmProviderError('PROVIDER_ERROR', 'x');
    expect(mapOpenAiError(original)).toBe(original);
  });
});

describe('OpenAiCompatibleLlmProvider', () => {
  it('falla claro si falta la API key del proveedor seleccionado', () => {
    expect(
      () =>
        new OpenAiCompatibleLlmProvider(
          makeConfig({ provider: 'deepseek', apiKey: undefined }),
        ),
    ).toThrow(/DEEPSEEK_API_KEY/);
    expect(
      () =>
        new OpenAiCompatibleLlmProvider(
          makeConfig({ provider: 'openrouter', apiKey: undefined }),
        ),
    ).toThrow(/OPENROUTER_API_KEY/);
    expect(
      () =>
        new OpenAiCompatibleLlmProvider(makeConfig({ provider: 'anthropic' })),
    ).toThrow(/no compatible/);
  });

  it.each<[OpenAiCompatibleProviderName, string]>([
    ['openai', 'https://api.openai.com/v1'],
    ['openrouter', 'https://openrouter.ai/api/v1'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/'],
    ['deepseek', 'https://api.deepseek.com/v1'],
  ])('configura name y baseURL por defecto para %s', (provider, baseUrl) => {
    const llm = new OpenAiCompatibleLlmProvider(
      makeConfig({ provider, model: `${provider}-model` }),
    );
    expect(llm.name).toBe(provider);
    expect(llm.model).toBe(`${provider}-model`);
    expect(
      (llm as unknown as { client: { baseURL: string } }).client.baseURL,
    ).toBe(baseUrl);
    expect(OPENAI_COMPATIBLE_DEFAULT_BASE_URLS[provider]).toBe(baseUrl);
  });

  it('streamea text_delta y message_complete con usage', async () => {
    const provider = new OpenAiCompatibleLlmProvider(makeConfig());
    const create = vi.fn().mockResolvedValue(
      fakeStream([
        {
          choices: [{ delta: { content: 'Hola ' }, finish_reason: null }],
          usage: null,
        },
        { choices: [{ delta: { content: 'mundo' }, finish_reason: 'stop' }] },
        {
          choices: [],
          usage: {
            prompt_tokens: 12,
            completion_tokens: 4,
            total_tokens: 16,
            prompt_tokens_details: { cached_tokens: 3 },
          },
        },
      ]),
    );
    setClient(provider, create);

    const events: unknown[] = [];
    for await (const event of provider.stream(makeRequest())) {
      events.push(event);
    }

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-test',
        max_tokens: 500,
        messages: expect.arrayContaining([
          { role: 'system', content: 'system' },
        ]),
        tools: expect.any(Array),
        stream: true,
        stream_options: { include_usage: true },
      }),
      { signal: expect.any(AbortSignal) },
    );
    expect(events).toEqual([
      { type: 'text_delta', text: 'Hola ' },
      { type: 'text_delta', text: 'mundo' },
      {
        type: 'message_complete',
        stopReason: 'end_turn',
        content: [{ type: 'text', text: 'Hola mundo' }],
        usage: {
          inputTokens: 12,
          outputTokens: 4,
          cacheReadInputTokens: 3,
        },
      },
    ]);
  });

  it('ensambla tool_calls troceados y tolera argumentos inválidos o id ausente', async () => {
    const provider = new OpenAiCompatibleLlmProvider(makeConfig());
    setClient(
      provider,
      vi.fn().mockResolvedValue(
        fakeStream([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'get_', arguments: '{"from":' },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          },
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      function: { name: 'summary', arguments: '"2026-12-01"}' },
                    },
                    {
                      index: 1,
                      function: { name: 'get_revenue', arguments: 'no-json' },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
          },
          {
            choices: [],
            usage: { prompt_tokens: 20, completion_tokens: 8 },
          },
        ]),
      ),
    );

    const events: unknown[] = [];
    for await (const event of provider.stream(makeRequest())) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: 'message_complete',
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 'call_1',
            name: 'get_summary',
            input: { from: '2026-12-01' },
          },
          {
            type: 'tool_use',
            id: 'call_1',
            name: 'get_revenue',
            input: {},
          },
        ],
        usage: { inputTokens: 20, outputTokens: 8 },
      },
    ]);
  });

  it('no llama al SDK si la señal ya está abortada', async () => {
    const provider = new OpenAiCompatibleLlmProvider(makeConfig());
    const create = vi.fn();
    setClient(provider, create);
    const controller = new AbortController();
    controller.abort();

    const iterate = async () => {
      for await (const _ of provider.stream(makeRequest(controller.signal))) {
        // vacío
      }
    };
    await expect(iterate()).rejects.toMatchObject({ code: 'ABORTED' });
    expect(create).not.toHaveBeenCalled();
  });

  it('aborta el stream y propaga ABORTED al cancelar la señal', async () => {
    const provider = new OpenAiCompatibleLlmProvider(makeConfig());
    const controller = new AbortController();
    const create = vi
      .fn()
      .mockImplementation(
        (_body: unknown, options: { signal: AbortSignal }) => {
          const stream = {
            async *[Symbol.asyncIterator]() {
              yield {
                choices: [{ delta: { content: 'Hola' }, finish_reason: null }],
              };
              await new Promise<never>((_, reject) => {
                if (options.signal.aborted) {
                  reject(new APIUserAbortError());
                  return;
                }
                options.signal.addEventListener(
                  'abort',
                  () => reject(new APIUserAbortError()),
                  { once: true },
                );
              });
            },
          };
          return Promise.resolve(stream);
        },
      );
    setClient(provider, create);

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
  });

  it('corta por inactividad del stream con PROVIDER_TIMEOUT', async () => {
    const provider = new OpenAiCompatibleLlmProvider(
      makeConfig({ providerStreamIdleTimeoutMs: 20 }),
    );
    const create = vi
      .fn()
      .mockImplementation(
        (_body: unknown, options: { signal: AbortSignal }) => {
          const stream = {
            [Symbol.asyncIterator]() {
              return {
                next: () =>
                  new Promise<never>((_, reject) => {
                    options.signal.addEventListener(
                      'abort',
                      () => reject(new APIUserAbortError()),
                      { once: true },
                    );
                  }),
              };
            },
          };
          return Promise.resolve(stream);
        },
      );
    setClient(provider, create);

    const iterate = async () => {
      for await (const _ of provider.stream(makeRequest())) {
        // vacío
      }
    };
    await expect(iterate()).rejects.toMatchObject({
      code: 'PROVIDER_TIMEOUT',
      retryable: true,
    });
    await expect(iterate()).rejects.toBeInstanceOf(LlmProviderError);
  });

  it('traduce errores al crear el stream a códigos del proveedor', async () => {
    const provider = new OpenAiCompatibleLlmProvider(makeConfig());
    setClient(
      provider,
      vi.fn().mockRejectedValue(Object.create(RateLimitError.prototype)),
    );
    const iterate = async () => {
      for await (const _ of provider.stream(makeRequest())) {
        // vacío
      }
    };
    await expect(iterate()).rejects.toMatchObject({
      code: 'PROVIDER_RATE_LIMITED',
      retryable: true,
    });
  });
});
