/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client';
import { FakeLlmProvider } from '../../test/helpers/fake-llm.provider';
import type { AiChatConfig } from './config/ai-chat.config';
import type { AiChatBlock, AiChatSseEvent } from './dto/ai-chat-sse-event.type';
import { AiChatOrchestrator } from './ai-chat.orchestrator';
import { LlmProviderError, type LlmContentBlock } from './llm/llm.types';
import { ToolInputError, ToolNotFoundError } from './tools/tool.errors';
import type { AiChatTool, ToolExecutionResult } from './tools/tool.types';
import { ToolRegistry } from './tools/tool.registry';

const TZ = 'America/Argentina/Buenos_Aires';
const USER = {
  userId: 'user-1',
  email: 'admin@example.com',
  role: Role.ADMIN,
  mustChangePassword: false,
};

const metricBlock: AiChatBlock = {
  type: 'metric_cards',
  title: 'Resumen',
  metrics: [{ key: 'revenue', label: 'Ingresos', value: 100, unit: 'ARS' }],
  meta: { timezone: TZ },
};

function makeConfig(overrides: Partial<AiChatConfig> = {}): AiChatConfig {
  return {
    maxIterations: 4,
    requestTimeoutMs: 5000,
    maxOutputTokens: 500,
    maxTotalOutputTokens: 2000,
    toolTimeoutMs: 200,
    businessTimezone: TZ,
    ...overrides,
  } as unknown as AiChatConfig;
}

function makeTool(
  name: string,
  executeImpl?: (input: unknown, ctx: unknown) => Promise<ToolExecutionResult>,
): AiChatTool<unknown> {
  return {
    name,
    label: `Ejecutando ${name}`,
    description: name,
    inputSchema: { type: 'object' },
    parseInput: (raw: unknown) => raw,
    execute:
      executeImpl ??
      (() =>
        Promise.resolve({
          data: { ok: true },
          blocks: [metricBlock],
          summary: `ok ${name}`,
          rowCount: 1,
          bytes: 20,
          truncated: false,
        })),
  };
}

function makeRegistry(tools: AiChatTool<unknown>[]) {
  const defaults = [
    'get_summary',
    'get_revenue',
    'get_appointments_report',
    'get_demand_heatmap',
    'get_top_services',
    'get_employee_performance',
    'get_customers_report',
    'get_inactive_customers',
    'list_appointments',
    'get_cash_close',
    'find_customers',
  ].map((name) => makeTool(name));
  const merged = defaults.map((tool, index) => tools[index] ?? tool);
  return new ToolRegistry(
    ...(merged as unknown as ConstructorParameters<typeof ToolRegistry>),
  );
}

function makeRegistryWithMap(
  overrides: Record<string, AiChatTool<unknown>>,
): ToolRegistry {
  const defaults = [
    'get_summary',
    'get_revenue',
    'get_appointments_report',
    'get_demand_heatmap',
    'get_top_services',
    'get_employee_performance',
    'get_customers_report',
    'get_inactive_customers',
    'list_appointments',
    'get_cash_close',
    'find_customers',
  ].map((name) => overrides[name] ?? makeTool(name));
  return makeRegistry(defaults);
}

function blockContent(block: LlmContentBlock | undefined): string {
  return block?.type === 'tool_result' ? block.content : '';
}

function run(
  config: AiChatConfig,
  provider: FakeLlmProvider,
  registry: ToolRegistry,
  overrides: Partial<Parameters<AiChatOrchestrator['run']>[0]> = {},
) {
  const events: AiChatSseEvent[] = [];
  const orchestrator = new AiChatOrchestrator(config, provider, registry);
  const signal = new AbortController().signal;
  const promise = orchestrator.run({
    user: USER,
    userId: USER.userId,
    conversationId: 'conv-1',
    requestId: 'req-1',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hola' }] }],
    signal,
    emit: (event) => events.push(event),
    onUsage: vi.fn().mockResolvedValue(true),
    onToolAudit: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
  return { promise, events };
}

describe('AiChatOrchestrator', () => {
  it('completa una respuesta de texto simple y contabiliza uso', async () => {
    const provider = new FakeLlmProvider([
      {
        textDeltas: ['Hola', ' mundo'],
        content: [{ type: 'text', text: 'Hola mundo' }],
        usage: { inputTokens: 20, outputTokens: 10 },
      },
    ]);
    const registry = makeRegistryWithMap({});
    const onUsage = vi.fn().mockResolvedValue(true);
    const { promise, events } = run(makeConfig(), provider, registry, {
      onUsage,
    });
    const result = await promise;

    expect(result.finishReason).toBe('completed');
    expect(result.text).toBe('Hola mundo');
    expect(result.inputTokens).toBe(20);
    expect(result.outputTokens).toBe(10);
    expect(events.filter((e) => e.type === 'text_delta')).toHaveLength(2);
    expect(onUsage).toHaveBeenCalledWith({ inputTokens: 20, outputTokens: 10 });
    expect(provider.calls[0]?.messages).toHaveLength(1);
    expect(provider.calls[0]?.tools).toHaveLength(11);
    expect(provider.calls[0]?.system).toContain(TZ);
  });

  it('ejecuta tools, emite eventos, reenvía tool_result y audita', async () => {
    const exec = vi.fn().mockResolvedValue({
      data: { revenue: 100 },
      blocks: [metricBlock],
      summary: 'Resumen ok',
      rowCount: 1,
      bytes: 30,
      truncated: false,
    });
    const registry = makeRegistryWithMap({
      get_summary: makeTool('get_summary', exec),
    });
    const provider = new FakeLlmProvider([
      {
        content: [
          { type: 'text', text: 'Consulto' },
          {
            type: 'tool_use',
            id: 'tu_1',
            name: 'get_summary',
            input: { from: '2026-12-01', to: '2026-12-27', notes: 'privado' },
          },
        ],
        stopReason: 'tool_use',
        usage: { inputTokens: 30, outputTokens: 10 },
      },
      {
        textDeltas: ['Según los datos...'],
        content: [{ type: 'text', text: 'Según los datos...' }],
        usage: { inputTokens: 40, outputTokens: 15 },
      },
    ]);
    const onToolAudit = vi.fn().mockResolvedValue(undefined);
    const { promise, events } = run(makeConfig(), provider, registry, {
      onToolAudit,
    });
    const result = await promise;

    expect(result.finishReason).toBe('completed');
    expect(result.text).toBe('Según los datos...');
    expect(result.blocks).toEqual([metricBlock]);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.type)).toEqual([
      'tool_started',
      'tool_result_summary',
      'blocks',
      'text_delta',
    ]);
    const secondCall = provider.calls[1]!;
    expect(secondCall.messages).toHaveLength(3);
    expect(secondCall.messages[2]?.content[0]).toMatchObject({
      type: 'tool_result',
      toolUseId: 'tu_1',
      content: JSON.stringify({
        data: { revenue: 100 },
        truncated: false,
      }),
    });
    expect(onToolAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'ok',
        toolName: 'get_summary',
        errorCode: null,
        userId: USER.userId,
        params: expect.objectContaining({ from: '2026-12-01' }),
      }),
    );
    expect(JSON.stringify(onToolAudit.mock.calls[0]?.[0])).not.toContain(
      'privado',
    );
  });

  it('devuelve error legible por tool desconocida o input inválido', async () => {
    const invalidTool = makeTool('get_summary', async () => {
      throw new ToolInputError(
        'Rango inválido: máximo 366 días',
        'RANGE_TOO_LONG',
      );
    });
    const registry = makeRegistryWithMap({ get_summary: invalidTool });
    const provider = new FakeLlmProvider([
      {
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'no_existe', input: {} },
          { type: 'tool_use', id: 'tu_2', name: 'get_summary', input: {} },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'Listo' }] },
    ]);
    const { promise, events } = run(makeConfig(), provider, registry);
    const result = await promise;

    expect(result.finishReason).toBe('completed');
    const secondCall = provider.calls[1]!;
    const toolResults = secondCall.messages[2]!.content;
    expect(toolResults[0]).toMatchObject({
      type: 'tool_result',
      toolUseId: 'tu_1',
      isError: true,
    });
    expect(blockContent(toolResults[0])).toContain('no existe');
    expect(toolResults[1]).toMatchObject({
      type: 'tool_result',
      toolUseId: 'tu_2',
      isError: true,
    });
    expect(blockContent(toolResults[1])).toContain('366 días');
    expect(
      events.filter(
        (e) => e.type === 'tool_result_summary' && e.data.status === 'error',
      ),
    ).toHaveLength(2);
    expect(ToolNotFoundError).toBeDefined();
  });

  it('traduce errores internos de tool sin filtrar stack traces', async () => {
    const broken = makeTool('get_summary', async () => {
      throw new Error('detalle interno sensible');
    });
    const registry = makeRegistryWithMap({ get_summary: broken });
    const provider = new FakeLlmProvider([
      {
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'get_summary', input: {} },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'Falló' }] },
    ]);
    const { promise } = run(makeConfig(), provider, registry);
    await promise;
    const toolResult = provider.calls[1]?.messages[2]?.content[0];
    expect(blockContent(toolResult)).not.toContain('detalle interno sensible');
    expect(blockContent(toolResult)).toContain('TOOL_ERROR');
  });

  it('corta tools colgadas por timeout', async () => {
    vi.useFakeTimers();
    try {
      const hanging = makeTool(
        'get_summary',
        (input, ctx) =>
          new Promise<ToolExecutionResult>((_, reject) => {
            const signal = (ctx as { signal: AbortSignal }).signal;
            signal.addEventListener('abort', () =>
              reject(new Error('aborted by timeout')),
            );
          }),
      );
      const registry = makeRegistryWithMap({ get_summary: hanging });
      const provider = new FakeLlmProvider([
        {
          content: [
            { type: 'tool_use', id: 'tu_1', name: 'get_summary', input: {} },
          ],
          stopReason: 'tool_use',
        },
        { content: [{ type: 'text', text: 'Timeout controlado' }] },
      ]);
      const { promise, events } = run(
        makeConfig({ toolTimeoutMs: 50 }),
        provider,
        registry,
      );
      await vi.advanceTimersByTimeAsync(60);
      const result = await promise;
      expect(result.finishReason).toBe('completed');
      const summary = events.find((e) => e.type === 'tool_result_summary');
      expect(summary).toMatchObject({
        type: 'tool_result_summary',
        data: { status: 'error', summary: expect.stringContaining('tardó') },
      });
      const toolResult = provider.calls[1]?.messages[2]?.content[0];
      expect(blockContent(toolResult)).toContain('TOOL_TIMEOUT');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ejecuta tools independientes en paralelo preservando orden', async () => {
    let active = 0;
    let maxActive = 0;
    const resolvers: (() => void)[] = [];
    const makeParallelTool = (name: string, value: number) =>
      makeTool(
        name,
        () =>
          new Promise<ToolExecutionResult>((resolve) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            resolvers.push(() => {
              active -= 1;
              resolve({
                data: { value },
                summary: `${name} ok`,
                bytes: 10,
                truncated: false,
              });
            });
          }),
      );
    const registry = makeRegistryWithMap({
      get_summary: makeParallelTool('get_summary', 1),
      get_revenue: makeParallelTool('get_revenue', 2),
    });
    const provider = new FakeLlmProvider([
      {
        content: [
          { type: 'tool_use', id: 't1', name: 'get_summary', input: {} },
          { type: 'tool_use', id: 't2', name: 'get_revenue', input: {} },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }] },
    ]);
    const { promise } = run(makeConfig(), provider, registry);
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    expect(maxActive).toBe(2);
    for (const resolve of resolvers) resolve();
    await promise;
    const toolResults = provider.calls[1]!.messages[2]!.content;
    expect(toolResults[0]).toMatchObject({ toolUseId: 't1' });
    expect(blockContent(toolResults[0])).toContain('"value":1');
    expect(toolResults[1]).toMatchObject({ toolUseId: 't2' });
    expect(blockContent(toolResults[1])).toContain('"value":2');
  });

  it('respeta máximo de iteraciones', async () => {
    const registry = makeRegistryWithMap({});
    const provider = new FakeLlmProvider([
      {
        content: [
          { type: 'tool_use', id: 't1', name: 'get_summary', input: {} },
        ],
        stopReason: 'tool_use',
      },
      {
        content: [
          { type: 'tool_use', id: 't2', name: 'get_summary', input: {} },
        ],
        stopReason: 'tool_use',
      },
    ]);
    const { promise, events } = run(
      makeConfig({ maxIterations: 2 }),
      provider,
      registry,
    );
    const result = await promise;
    expect(result.finishReason).toBe('max_iterations');
    expect(
      events.some(
        (e) => e.type === 'error' && e.data.code === 'MAX_ITERATIONS',
      ),
    ).toBe(true);
  });

  it('corta por abort, error de proveedor, max_tokens, presupuesto y tokens', async () => {
    const registry = makeRegistryWithMap({});

    const aborted = new AbortController();
    aborted.abort();
    const providerAborted = new FakeLlmProvider([]);
    const abortRun = run(makeConfig(), providerAborted, registry, {
      signal: aborted.signal,
    });
    expect((await abortRun.promise).finishReason).toBe('aborted');
    expect(providerAborted.calls).toHaveLength(0);

    const providerError = new FakeLlmProvider([
      {
        error: new LlmProviderError(
          'PROVIDER_RATE_LIMITED',
          'El proveedor está limitando las consultas',
          true,
        ),
      },
    ]);
    const errorRun = run(makeConfig(), providerError, registry);
    expect((await errorRun.promise).finishReason).toBe('error');
    expect(
      errorRun.events.some(
        (e) => e.type === 'error' && e.data.code === 'PROVIDER_RATE_LIMITED',
      ),
    ).toBe(true);

    const providerMaxTokens = new FakeLlmProvider([
      { content: [{ type: 'text', text: 'corte' }], stopReason: 'max_tokens' },
    ]);
    const maxTokensRun = run(makeConfig(), providerMaxTokens, registry);
    expect((await maxTokensRun.promise).finishReason).toBe('error');
    expect(
      maxTokensRun.events.some(
        (e) => e.type === 'error' && e.data.code === 'MAX_OUTPUT_TOKENS',
      ),
    ).toBe(true);

    const providerBudget = new FakeLlmProvider([
      { content: [{ type: 'text', text: 'hola' }] },
    ]);
    const budgetRun = run(makeConfig(), providerBudget, registry, {
      onUsage: vi.fn().mockResolvedValue(false),
    });
    expect((await budgetRun.promise).finishReason).toBe('error');
    expect(
      budgetRun.events.some(
        (e) => e.type === 'error' && e.data.code === 'BUDGET_EXCEEDED',
      ),
    ).toBe(true);

    const providerTokens = new FakeLlmProvider([
      {
        content: [{ type: 'text', text: 'hola' }],
        usage: { inputTokens: 100, outputTokens: 100 },
      },
    ]);
    const tokensRun = run(
      makeConfig({ maxTotalOutputTokens: 50 }),
      providerTokens,
      registry,
    );
    expect((await tokensRun.promise).finishReason).toBe('error');
    expect(
      tokensRun.events.some(
        (e) => e.type === 'error' && e.data.code === 'OUTPUT_TOKEN_LIMIT',
      ),
    ).toBe(true);
  });

  it('soporta tool_use con stopReason pero sin bloques y stopReason other', async () => {
    const registry = makeRegistryWithMap({});
    const provider = new FakeLlmProvider([
      { content: [{ type: 'text', text: 'sin tool' }], stopReason: 'tool_use' },
    ]);
    const { promise } = run(makeConfig(), provider, registry);
    expect((await promise).finishReason).toBe('completed');

    const providerOther = new FakeLlmProvider([
      { content: [{ type: 'text', text: 'otro' }], stopReason: 'other' },
    ]);
    const otherRun = run(makeConfig(), providerOther, registry);
    expect((await otherRun.promise).finishReason).toBe('completed');
  });
});
