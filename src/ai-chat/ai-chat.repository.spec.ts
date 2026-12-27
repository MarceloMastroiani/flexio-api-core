/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../common/prisma/prisma.service';
import { AiChatRepository } from './ai-chat.repository';

function makePrisma() {
  const prisma = {
    chatConversation: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    chatMessage: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    aiUsageDaily: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    aiToolCallAudit: {
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: typeof prisma) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };
  return prisma;
}

function usageRow(inputTokens: number, outputTokens: number, requests = 0) {
  return {
    id: 'u',
    scope: 'USER',
    scopeId: 'user-1',
    dayKey: '2026-12-27',
    requests,
    inputTokens: BigInt(inputTokens),
    outputTokens: BigInt(outputTokens),
    cacheReadTokens: BigInt(0),
    updatedAt: new Date(),
  };
}

describe('AiChatRepository', () => {
  it('crea/actualiza mensajes con bloques JSON y lista recientes invertidos', async () => {
    const prisma = makePrisma();
    prisma.chatMessage.create.mockResolvedValue({ id: 'm1' });
    prisma.chatConversation.update.mockResolvedValue({});
    const repo = new AiChatRepository(prisma as unknown as PrismaService);

    await repo.appendMessage({
      conversationId: 'conv-1',
      role: 'assistant',
      content: 'hola',
      blocks: [{ type: 'table', rows: [] }],
      model: 'claude-test',
      inputTokens: 1,
      outputTokens: 2,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    expect(prisma.chatMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: 'conv-1',
        role: 'assistant',
        content: 'hola',
        status: 'completed',
        blocks: [{ type: 'table', rows: [] }],
        model: 'claude-test',
        inputTokens: 1,
        outputTokens: 2,
      }),
    });
    expect(prisma.chatConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conv-1' },
        data: expect.objectContaining({ expiresAt: expect.any(Date) }),
      }),
    );

    expect(await repo.getRecentMessages('conv-1', 0)).toEqual([]);
    prisma.chatMessage.findMany.mockResolvedValue([
      { id: 'm2', content: 'dos' },
      { id: 'm1', content: 'uno' },
    ]);
    const recent = await repo.getRecentMessages('conv-1', 2);
    expect(recent.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('crea y busca conversación solo por usuario', async () => {
    const prisma = makePrisma();
    prisma.chatConversation.create.mockResolvedValue({ id: 'conv-1' });
    prisma.chatConversation.findFirst.mockResolvedValue({ id: 'conv-1' });
    const repo = new AiChatRepository(prisma as unknown as PrismaService);

    await repo.createConversation('user-1', null, new Date());
    expect(prisma.chatConversation.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        expiresAt: expect.any(Date),
      },
    });
    await repo.findConversationForUser('conv-1', 'user-1');
    expect(prisma.chatConversation.findFirst).toHaveBeenCalledWith({
      where: { id: 'conv-1', userId: 'user-1' },
    });
  });

  it('lista conversaciones paginadas y obtiene/borra por usuario', async () => {
    const prisma = makePrisma();
    prisma.chatConversation.findMany.mockResolvedValue([
      { id: 'c1' },
      { id: 'c2' },
      { id: 'c3' },
    ]);
    const repo = new AiChatRepository(prisma as unknown as PrismaService);
    const page = await repo.listConversations('user-1', 2);
    expect(page.items.map((i) => i.id)).toEqual(['c1', 'c2']);
    expect(page.nextCursor).toBe('c2');
    expect(prisma.chatConversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 3 }),
    );

    prisma.chatConversation.findMany.mockResolvedValue([{ id: 'c1' }]);
    const last = await repo.listConversations('user-1', 2, 'cursor-id');
    expect(last.nextCursor).toBeNull();
    expect(prisma.chatConversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { id: 'cursor-id' },
        skip: 1,
      }),
    );

    prisma.chatConversation.findFirst.mockResolvedValue({
      id: 'c1',
      messages: [],
    });
    await repo.getConversationWithMessages('c1', 'user-1');
    expect(prisma.chatConversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c1', userId: 'user-1' },
      }),
    );

    prisma.chatConversation.deleteMany.mockResolvedValue({ count: 1 });
    expect(await repo.deleteConversationForUser('c1', 'user-1')).toBe(1);
  });

  it('reserva presupuesto diario permitido y rechaza por usuario/instalación', async () => {
    const prisma = makePrisma();
    prisma.$transaction.mockImplementationOnce(async (fn: unknown) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    let rows: Record<string, unknown> = {};
    prisma.aiUsageDaily.findUnique.mockImplementation(
      ({ where }: { where: { scope_scopeId_dayKey: { scope: string } } }) =>
        Promise.resolve(rows[where.scope_scopeId_dayKey.scope] ?? null),
    );
    prisma.aiUsageDaily.upsert.mockResolvedValue({});
    const repo = new AiChatRepository(prisma as unknown as PrismaService);

    const allowed = await repo.reserveDailyBudget({
      userId: 'user-1',
      dayKey: '2026-12-27',
      maxRequestsPerUser: 10,
      maxRequestsInstallation: 50,
      maxTokensPerUser: 1000,
      maxTokensInstallation: 5000,
    });
    expect(allowed).toEqual({
      allowed: true,
      userTokens: 0,
      installationTokens: 0,
    });
    expect(prisma.aiUsageDaily.upsert).toHaveBeenCalledTimes(2);

    prisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    rows = { USER: usageRow(1000, 0, 1) };
    const deniedUser = await repo.reserveDailyBudget({
      userId: 'user-1',
      dayKey: '2026-12-27',
      maxRequestsPerUser: 10,
      maxRequestsInstallation: 50,
      maxTokensPerUser: 1000,
      maxTokensInstallation: 5000,
    });
    expect(deniedUser).toMatchObject({ allowed: false, reason: 'USER' });

    rows = { INSTALLATION: usageRow(5000, 0, 1) };
    const deniedInstallation = await repo.reserveDailyBudget({
      userId: 'user-1',
      dayKey: '2026-12-27',
      maxRequestsPerUser: 10,
      maxRequestsInstallation: 50,
      maxTokensPerUser: 1000,
      maxTokensInstallation: 5000,
    });
    expect(deniedInstallation).toMatchObject({
      allowed: false,
      reason: 'INSTALLATION',
    });
  });

  it('acumula tokens por usuario e instalación y audita tool calls', async () => {
    const prisma = makePrisma();
    prisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: typeof prisma) => Promise<unknown>)(prisma),
    );
    prisma.aiUsageDaily.upsert
      .mockResolvedValueOnce(usageRow(10, 5))
      .mockResolvedValueOnce(usageRow(10, 5));
    prisma.aiToolCallAudit.create.mockResolvedValue({ id: 'a1' });
    const repo = new AiChatRepository(prisma as unknown as PrismaService);

    const totals = await repo.addTokenUsage({
      userId: 'user-1',
      dayKey: '2026-12-27',
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 2,
    });
    expect(totals).toEqual({ userTokens: 15, installationTokens: 15 });
    expect(prisma.aiUsageDaily.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          inputTokens: { increment: BigInt(10) },
          outputTokens: { increment: BigInt(5) },
          cacheReadTokens: { increment: BigInt(2) },
        },
      }),
    );

    await repo.recordToolCall({
      userId: 'user-1',
      conversationId: null,
      requestId: 'req-1',
      toolName: 'get_summary',
      params: { from: '2026-12-01' },
      outcome: 'ok',
      durationMs: 2.9,
    });
    expect(prisma.aiToolCallAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        durationMs: 2,
        conversationId: null,
        errorCode: null,
        params: { from: '2026-12-01' },
      }),
    });
  });

  it('purga conversaciones vencidas, auditoría y uso antiguos', async () => {
    const prisma = makePrisma();
    prisma.chatConversation.deleteMany.mockResolvedValue({ count: 2 });
    prisma.aiToolCallAudit.deleteMany.mockResolvedValue({ count: 3 });
    prisma.aiUsageDaily.deleteMany.mockResolvedValue({ count: 4 });
    const repo = new AiChatRepository(prisma as unknown as PrismaService);

    const result = await repo.purgeExpired(
      new Date('2026-12-27T12:00:00.000Z'),
      {
        auditRetentionDays: 180,
        usageRetentionDays: 365,
      },
    );
    expect(result).toEqual({ conversations: 2, audits: 3, usage: 4 });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Array));
  });
});
