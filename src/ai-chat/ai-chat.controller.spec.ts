/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return */
import { EventEmitter } from 'node:events';
import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client';
import { AiChatController } from './ai-chat.controller';
import type { AiChatService, PreparedChat } from './ai-chat.service';
import type { AiChatConfig } from './config/ai-chat.config';
import { createAiChatRateLimitException } from './errors/ai-chat-errors';

const USER = {
  userId: 'user-1',
  email: 'admin@example.com',
  role: Role.ADMIN,
  mustChangePassword: false,
};

function makeRes() {
  const emitter = new EventEmitter();
  const res = Object.assign(emitter, {
    status: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    writableEnded: false,
    destroyed: false,
  });
  return res;
}

function makeReq() {
  return Object.assign(new EventEmitter(), { user: USER });
}

function prepared(): PreparedChat {
  return {
    conversationId: 'conv-1',
    messageId: 'msg-1',
    requestId: 'req-1',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hola' }] }],
    dayKey: '2026-12-27',
    releaseSlot: vi.fn(),
  };
}

function makeService(overrides: Record<string, unknown> = {}) {
  return {
    prepareChat: vi.fn().mockResolvedValue(prepared()),
    runPreparedChat: vi.fn(async ({ emit }: { emit: (e: unknown) => void }) => {
      emit({
        type: 'start',
        data: {
          conversationId: 'conv-1',
          requestId: 'req-1',
          messageId: 'msg-1',
        },
      });
      emit({
        type: 'done',
        data: {
          conversationId: 'conv-1',
          messageId: 'msg-1',
          finishReason: 'completed',
        },
      });
    }),
    listConversations: vi
      .fn()
      .mockResolvedValue({ items: [], nextCursor: null }),
    getConversationMessages: vi
      .fn()
      .mockResolvedValue({ id: 'conv-1', messages: [] }),
    deleteConversation: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as AiChatService;
}

describe('AiChatController', () => {
  const config = { requestTimeoutMs: 1000 } as unknown as AiChatConfig;

  it('abre SSE, emite eventos y libera el slot al finalizar', async () => {
    const service = makeService();
    const preparedChat = prepared();
    (service.prepareChat as ReturnType<typeof vi.fn>).mockResolvedValue(
      preparedChat,
    );
    const controller = new AiChatController(service, config);
    const req = makeReq();
    const res = makeRes();

    await controller.sendMessage(
      { message: 'Hola' },
      req as unknown as Request & { user: typeof USER },
      res as unknown as Response,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('event: start\n'),
    );
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining('event: done\n'),
    );
    expect(res.end).toHaveBeenCalled();
    expect(preparedChat.releaseSlot).toHaveBeenCalledTimes(1);
  });

  it('setea Retry-After y propaga el error si prepareChat rechaza', async () => {
    const service = makeService({
      prepareChat: vi
        .fn()
        .mockRejectedValue(
          createAiChatRateLimitException('DAILY_BUDGET_EXCEEDED', 'límite', 42),
        ),
    });
    const controller = new AiChatController(service, config);
    const res = makeRes();
    await expect(
      controller.sendMessage(
        { message: 'Hola' },
        makeReq() as unknown as Request & { user: typeof USER },
        res as unknown as Response,
      ),
    ).rejects.toBeInstanceOf(HttpException);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '42');
  });

  it('emite error SSE acotado si runPreparedChat falla inesperadamente', async () => {
    const service = makeService({
      runPreparedChat: vi.fn().mockRejectedValue(new Error('detalle privado')),
    });
    const controller = new AiChatController(service, config);
    const res = makeRes();
    await controller.sendMessage(
      { message: 'Hola' },
      makeReq() as unknown as Request & { user: typeof USER },
      res as unknown as Response,
    );
    const writes = res.write.mock.calls.map((c) => c[0]).join('');
    expect(writes).toContain('"code":"INTERNAL_ERROR"');
    expect(writes).not.toContain('detalle privado');
    expect(res.end).toHaveBeenCalled();
  });

  it('delega endpoints de conversaciones con el userId autenticado', async () => {
    const service = makeService();
    const controller = new AiChatController(service, config);
    const req = makeReq() as unknown as Request & { user: typeof USER };

    await controller.listConversations(req, { limit: 10 });
    expect(service.listConversations).toHaveBeenCalledWith(
      USER.userId,
      10,
      undefined,
    );

    await controller.getConversationMessages(req, 'conv-1');
    expect(service.getConversationMessages).toHaveBeenCalledWith(
      'conv-1',
      USER.userId,
    );

    await controller.deleteConversation(req, 'conv-1');
    expect(service.deleteConversation).toHaveBeenCalledWith(
      'conv-1',
      USER.userId,
    );
  });
});
