/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-assignment */
import { HttpException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client';
import { AiChatService, type PreparedChat } from './ai-chat.service';
import type { AiChatOrchestrator } from './ai-chat.orchestrator';
import type { AiChatRepository } from './ai-chat.repository';
import type { AiChatConfig } from './config/ai-chat.config';
import type { AiChatSseEvent } from './dto/ai-chat-sse-event.type';

const USER = {
  userId: 'user-1',
  email: 'admin@example.com',
  role: Role.ADMIN,
  mustChangePassword: false,
};

const TZ = 'America/Argentina/Buenos_Aires';

function makeConfig(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    businessTimezone: TZ,
    maxActiveStreamsPerUser: 1,
    dailyBudgetTokensPerUser: 1000,
    dailyBudgetRequestsPerUser: 10,
    dailyBudgetTokensInstallation: 5000,
    dailyBudgetRequestsInstallation: 50,
    persistenceEnabled: true,
    conversationRetentionDays: 30,
    maxHistoryMessages: 4,
    model: 'claude-test',
    ...overrides,
  } as unknown as AiChatConfig;
}

function makeRepo(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    reserveDailyBudget: vi.fn().mockResolvedValue({
      allowed: true,
      userTokens: 0,
      installationTokens: 0,
    }),
    createConversation: vi.fn().mockResolvedValue({
      id: 'conv-new',
      title: 'Hola',
      expiresAt: new Date(),
    }),
    findConversationForUser: vi.fn(),
    getRecentMessages: vi.fn().mockResolvedValue([]),
    appendMessage: vi.fn().mockResolvedValue({ id: 'm1' }),
    addTokenUsage: vi.fn().mockResolvedValue({
      userTokens: 10,
      installationTokens: 10,
    }),
    recordToolCall: vi.fn().mockResolvedValue({ id: 'a1' }),
    listConversations: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'conv-1',
          title: 'T',
          updatedAt: new Date('2026-12-27T10:00:00.000Z'),
          expiresAt: new Date('2027-01-26T10:00:00.000Z'),
        },
      ],
      nextCursor: null,
    }),
    getConversationWithMessages: vi.fn(),
    deleteConversationForUser: vi.fn(),
    ...overrides,
  } as unknown as AiChatRepository;
}

function makeOrchestrator(
  impl?: (input: Parameters<AiChatOrchestrator['run']>[0]) => Promise<unknown>,
) {
  return {
    run:
      impl ??
      vi.fn(() =>
        Promise.resolve({
          finishReason: 'completed',
          content: [{ type: 'text', text: 'Respuesta' }],
          text: 'Respuesta',
          blocks: [],
          inputTokens: 10,
          outputTokens: 5,
        }),
      ),
  } as unknown as AiChatOrchestrator;
}

function prepared(overrides: Partial<PreparedChat> = {}): PreparedChat {
  return {
    conversationId: 'conv-1',
    messageId: 'msg-1',
    requestId: 'req-1',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hola' }] }],
    dayKey: '2026-12-27',
    releaseSlot: vi.fn(),
    ...overrides,
  };
}

describe('AiChatService.prepareChat', () => {
  it('crea conversación, sanea historial y persiste mensaje de usuario', async () => {
    const repo = makeRepo();
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    const result = await service.prepareChat(USER, {
      message: '  ¿Cuánto facturamos?  ',
      history: [
        { role: 'assistant', content: 'fuera de orden' },
        { role: 'user', content: 'Pregunta previa' },
        { role: 'assistant', content: 'Respuesta previa' },
      ],
    });

    expect(repo.createConversation).toHaveBeenCalledWith(
      USER.userId,
      '¿Cuánto facturamos?',
      expect.any(Date),
    );
    expect(repo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-new',
        role: 'user',
        content: '  ¿Cuánto facturamos?  ',
      }),
    );
    expect(result.conversationId).toBe('conv-new');
    expect(result.messages).toEqual([
      {
        role: 'user',
        content: [{ type: 'text', text: 'Pregunta previa' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Respuesta previa' }],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: '  ¿Cuánto facturamos?  ' }],
      },
    ]);
    result.releaseSlot();
  });

  it('rechaza por concurrencia y libera el slot al terminar', async () => {
    const repo = makeRepo();
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    const first = await service.prepareChat(USER, { message: 'uno' });
    await expect(
      service.prepareChat(USER, { message: 'dos' }),
    ).rejects.toBeInstanceOf(HttpException);
    first.releaseSlot();
    const second = await service.prepareChat(USER, { message: 'tres' });
    second.releaseSlot();
  });

  it('rechaza con 429 y Retry-After lógico si se agotó el presupuesto', async () => {
    const repo = makeRepo({
      reserveDailyBudget: vi.fn().mockResolvedValue({
        allowed: false,
        reason: 'USER',
        userTokens: 1000,
        installationTokens: 1000,
      }),
    });
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    await expect(
      service.prepareChat(USER, { message: 'hola' }),
    ).rejects.toMatchObject({
      response: {
        code: 'DAILY_BUDGET_EXCEEDED',
        retryAfterSeconds: expect.any(Number),
      },
    });
    // El slot se libera tras el error
    repo.reserveDailyBudget = vi.fn().mockResolvedValue({
      allowed: true,
      userTokens: 0,
      installationTokens: 0,
    });
    const ok = await service.prepareChat(USER, { message: 'hola' });
    ok.releaseSlot();
  });

  it('continúa conversación existente, recorta historial y falla si no es propia', async () => {
    const repo = makeRepo({
      findConversationForUser: vi.fn().mockResolvedValue({ id: 'conv-1' }),
      getRecentMessages: vi.fn().mockResolvedValue([
        { role: 'assistant', content: 'huérfano' },
        { role: 'user', content: 'u1' },
        { role: 'assistant', content: 'a1' },
        { role: 'user', content: 'u2' },
        { role: 'assistant', content: 'a2' },
        { role: 'user', content: 'u3' },
      ]),
    });
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    const result = await service.prepareChat(USER, {
      message: 'nuevo',
      conversationId: '123e4567-e89b-12d3-a456-426614174000',
      history: [{ role: 'user', content: 'ignorado' }],
    });
    expect(repo.findConversationForUser).toHaveBeenCalledWith(
      '123e4567-e89b-12d3-a456-426614174000',
      USER.userId,
    );
    // Recorte a maxHistoryMessages=4 y recorte del primer turno assistant huérfano
    expect(result.messages).toHaveLength(4);
    expect(result.messages[0]).toEqual({
      role: 'user',
      content: [{ type: 'text', text: 'u2' }],
    });
    result.releaseSlot();

    repo.findConversationForUser = vi.fn().mockResolvedValue(null);
    await expect(
      service.prepareChat(USER, {
        message: 'nuevo',
        conversationId: '123e4567-e89b-12d3-a456-426614174000',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('funciona sin persistencia y respeta el conversationId recibido', async () => {
    const repo = makeRepo();
    const service = new AiChatService(
      makeConfig({ persistenceEnabled: false }),
      repo,
      makeOrchestrator(),
    );
    const result = await service.prepareChat(USER, {
      message: 'hola',
      conversationId: 'conv-externa',
    });
    expect(result.conversationId).toBe('conv-externa');
    expect(repo.createConversation).not.toHaveBeenCalled();
    expect(repo.appendMessage).not.toHaveBeenCalled();
    result.releaseSlot();

    await expect(
      service.listConversations(USER.userId, 20),
    ).rejects.toMatchObject({
      response: { code: 'PERSISTENCE_DISABLED' },
    });
  });
});

describe('AiChatService.runPreparedChat', () => {
  it('emite start, text_delta y done, y persiste la respuesta', async () => {
    const repo = makeRepo();
    const orchestrator = makeOrchestrator(async (input) => {
      input.emit({ type: 'text_delta', data: { text: 'Respuesta' } });
      await input.onUsage?.({ inputTokens: 10, outputTokens: 5 });
      await input.onToolAudit?.({
        userId: USER.userId,
        conversationId: 'conv-1',
        requestId: 'req-1',
        toolName: 'get_summary',
        params: {},
        outcome: 'ok',
        durationMs: 2,
      });
      return {
        finishReason: 'completed',
        content: [{ type: 'text', text: 'Respuesta' }],
        text: 'Respuesta',
        blocks: [],
        inputTokens: 10,
        outputTokens: 5,
      };
    });
    const service = new AiChatService(makeConfig(), repo, orchestrator);
    const events: AiChatSseEvent[] = [];
    await service.runPreparedChat({
      user: USER,
      prepared: prepared(),
      signal: new AbortController().signal,
      emit: (event) => events.push(event),
    });

    expect(events.map((e) => e.type)).toEqual(['start', 'text_delta', 'done']);
    expect(repo.addTokenUsage).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER.userId, dayKey: '2026-12-27' }),
    );
    expect(repo.recordToolCall).toHaveBeenCalled();
    expect(repo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        content: 'Respuesta',
        status: 'completed',
        model: 'claude-test',
        inputTokens: 10,
        outputTokens: 5,
      }),
    );
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      data: { finishReason: 'completed' },
    });
  });

  it('propaga timeout de request como evento error', async () => {
    const repo = makeRepo();
    const controller = new AbortController();
    controller.abort(new Error('REQUEST_TIMEOUT'));
    const orchestrator = makeOrchestrator(async () => ({
      finishReason: 'aborted',
      content: [],
      text: '',
      blocks: [],
      inputTokens: 0,
      outputTokens: 0,
    }));
    const service = new AiChatService(makeConfig(), repo, orchestrator);
    const events: AiChatSseEvent[] = [];
    await service.runPreparedChat({
      user: USER,
      prepared: prepared(),
      signal: controller.signal,
      emit: (event) => events.push(event),
    });
    expect(
      events.some(
        (e) => e.type === 'error' && e.data.code === 'REQUEST_TIMEOUT',
      ),
    ).toBe(true);
    expect(repo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'aborted' }),
    );
  });

  it('traduce excepción del orquestador a error interno sin stack', async () => {
    const repo = makeRepo();
    const orchestrator = makeOrchestrator(async () => {
      throw new Error('detalle interno');
    });
    const service = new AiChatService(makeConfig(), repo, orchestrator);
    const events: AiChatSseEvent[] = [];
    await service.runPreparedChat({
      user: USER,
      prepared: prepared(),
      signal: new AbortController().signal,
      emit: (event) => events.push(event),
    });
    const errorEvent = events.find((e) => e.type === 'error');
    expect(errorEvent).toMatchObject({
      type: 'error',
      data: { code: 'INTERNAL_ERROR' },
    });
    expect(JSON.stringify(events)).not.toContain('detalle interno');
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      data: { finishReason: 'error' },
    });
  });

  it('corta si se supera presupuesto al registrar tokens y tolera fallo de persistencia', async () => {
    const repo = makeRepo({
      addTokenUsage: vi.fn().mockResolvedValue({
        userTokens: 99999,
        installationTokens: 99999,
      }),
      appendMessage: vi.fn().mockRejectedValue(new Error('db caída')),
    });
    const orchestrator = makeOrchestrator(async (input) => {
      await input.onUsage?.({ inputTokens: 10, outputTokens: 5 });
      return {
        finishReason: 'completed',
        content: [],
        text: '',
        blocks: [],
        inputTokens: 10,
        outputTokens: 5,
      };
    });
    const service = new AiChatService(makeConfig(), repo, orchestrator);
    const events: AiChatSseEvent[] = [];
    await service.runPreparedChat({
      user: USER,
      prepared: prepared(),
      signal: new AbortController().signal,
      emit: (event) => events.push(event),
    });
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      data: { finishReason: 'completed' },
    });
  });
});

describe('AiChatService conversaciones', () => {
  it('lista conversaciones con límite acotado', async () => {
    const repo = makeRepo();
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    const result = await service.listConversations(USER.userId, 500);
    expect(repo.listConversations).toHaveBeenCalledWith(
      USER.userId,
      50,
      undefined,
    );
    expect(result).toEqual({
      items: [
        {
          id: 'conv-1',
          title: 'T',
          updatedAt: '2026-12-27T10:00:00.000Z',
          expiresAt: '2027-01-26T10:00:00.000Z',
        },
      ],
      nextCursor: null,
    });
  });

  it('obtiene mensajes propios y 404 si no existe', async () => {
    const repo = makeRepo({
      getConversationWithMessages: vi.fn().mockResolvedValue({
        id: 'conv-1',
        title: 'T',
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'hola',
            blocks: null,
            status: 'completed',
            createdAt: new Date('2026-12-27T10:00:00.000Z'),
          },
        ],
      }),
    });
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    const result = await service.getConversationMessages('conv-1', USER.userId);
    expect(result.messages[0]).toMatchObject({
      id: 'm1',
      createdAt: '2026-12-27T10:00:00.000Z',
    });

    repo.getConversationWithMessages = vi.fn().mockResolvedValue(null);
    await expect(
      service.getConversationMessages('conv-1', USER.userId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('borra conversación propia y 404 si no existe', async () => {
    const repo = makeRepo({
      deleteConversationForUser: vi
        .fn()
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0),
    });
    const service = new AiChatService(makeConfig(), repo, makeOrchestrator());
    await expect(
      service.deleteConversation('conv-1', USER.userId),
    ).resolves.toBeUndefined();
    await expect(
      service.deleteConversation('conv-1', USER.userId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
