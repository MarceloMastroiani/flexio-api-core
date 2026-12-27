import { Injectable } from '@nestjs/common';
import type {
  AiToolCallAudit,
  ChatConversation,
  ChatMessage,
} from '../../generated/prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';

export interface AppendMessageInput {
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  blocks?: unknown;
  status?: 'completed' | 'aborted' | 'error';
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  expiresAt?: Date;
}

export interface ToolAuditRecord {
  userId: string;
  conversationId?: string | null;
  requestId: string;
  toolName: string;
  params: unknown;
  outcome: 'ok' | 'error' | 'denied';
  durationMs: number;
  errorCode?: string | null;
}

export interface UsageRecordInput {
  userId: string;
  dayKey: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
}

export interface DailyBudgetReservationInput {
  userId: string;
  dayKey: string;
  maxRequestsPerUser: number;
  maxRequestsInstallation: number;
  maxTokensPerUser: number;
  maxTokensInstallation: number;
}

export type DailyBudgetReservationReason = 'USER' | 'INSTALLATION';

export interface DailyBudgetReservation {
  allowed: boolean;
  reason?: DailyBudgetReservationReason;
  userTokens: number;
  installationTokens: number;
}

const INSTALLATION_SCOPE = 'INSTALLATION';
const INSTALLATION_SCOPE_ID = 'installation';

function usageToTokens(row: {
  inputTokens: bigint;
  outputTokens: bigint;
}): number {
  return Number(row.inputTokens) + Number(row.outputTokens);
}

@Injectable()
export class AiChatRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findConversationForUser(
    id: string,
    userId: string,
  ): Promise<ChatConversation | null> {
    return this.prisma.chatConversation.findFirst({ where: { id, userId } });
  }

  async createConversation(
    userId: string,
    title: string | null,
    expiresAt: Date,
  ): Promise<ChatConversation> {
    return this.prisma.chatConversation.create({
      data: {
        userId,
        ...(title !== null ? { title } : {}),
        expiresAt,
      },
    });
  }

  async appendMessage(input: AppendMessageInput): Promise<ChatMessage> {
    const created = await this.prisma.chatMessage.create({
      data: {
        conversationId: input.conversationId,
        role: input.role,
        content: input.content,
        status: input.status ?? 'completed',
        ...(input.blocks !== undefined && input.blocks !== null
          ? { blocks: input.blocks }
          : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.inputTokens !== undefined
          ? { inputTokens: input.inputTokens }
          : {}),
        ...(input.outputTokens !== undefined
          ? { outputTokens: input.outputTokens }
          : {}),
      },
    });

    await this.prisma.chatConversation.update({
      where: { id: input.conversationId },
      data: {
        updatedAt: new Date(),
        ...(input.expiresAt !== undefined
          ? { expiresAt: input.expiresAt }
          : {}),
      },
    });

    return created;
  }

  async getRecentMessages(
    conversationId: string,
    limit: number,
  ): Promise<ChatMessage[]> {
    if (limit <= 0) return [];
    const messages = await this.prisma.chatMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return messages.reverse();
  }

  async listConversations(userId: string, limit: number, cursor?: string) {
    const rows = await this.prisma.chatConversation.findMany({
      where: { userId },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        updatedAt: true,
        expiresAt: true,
      },
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    return {
      items,
      nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null,
    };
  }

  async getConversationWithMessages(id: string, userId: string) {
    return this.prisma.chatConversation.findFirst({
      where: { id, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            role: true,
            content: true,
            blocks: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async deleteConversationForUser(id: string, userId: string): Promise<number> {
    const result = await this.prisma.chatConversation.deleteMany({
      where: { id, userId },
    });
    return result.count;
  }

  async reserveDailyBudget(
    input: DailyBudgetReservationInput,
  ): Promise<DailyBudgetReservation> {
    return this.prisma.$transaction(async (tx) => {
      const userRow = await tx.aiUsageDaily.findUnique({
        where: {
          scope_scopeId_dayKey: {
            scope: 'USER',
            scopeId: input.userId,
            dayKey: input.dayKey,
          },
        },
      });
      const installationRow = await tx.aiUsageDaily.findUnique({
        where: {
          scope_scopeId_dayKey: {
            scope: INSTALLATION_SCOPE,
            scopeId: INSTALLATION_SCOPE_ID,
            dayKey: input.dayKey,
          },
        },
      });

      const userTokens = userRow ? usageToTokens(userRow) : 0;
      const installationTokens = installationRow
        ? usageToTokens(installationRow)
        : 0;
      const userRequests = userRow?.requests ?? 0;
      const installationRequests = installationRow?.requests ?? 0;

      if (
        userRequests >= input.maxRequestsPerUser ||
        userTokens >= input.maxTokensPerUser
      ) {
        return {
          allowed: false,
          reason: 'USER' as const,
          userTokens,
          installationTokens,
        };
      }
      if (
        installationRequests >= input.maxRequestsInstallation ||
        installationTokens >= input.maxTokensInstallation
      ) {
        return {
          allowed: false,
          reason: 'INSTALLATION' as const,
          userTokens,
          installationTokens,
        };
      }

      await tx.aiUsageDaily.upsert({
        where: {
          scope_scopeId_dayKey: {
            scope: 'USER',
            scopeId: input.userId,
            dayKey: input.dayKey,
          },
        },
        create: {
          scope: 'USER',
          scopeId: input.userId,
          dayKey: input.dayKey,
          requests: 1,
        },
        update: { requests: { increment: 1 } },
      });
      await tx.aiUsageDaily.upsert({
        where: {
          scope_scopeId_dayKey: {
            scope: INSTALLATION_SCOPE,
            scopeId: INSTALLATION_SCOPE_ID,
            dayKey: input.dayKey,
          },
        },
        create: {
          scope: INSTALLATION_SCOPE,
          scopeId: INSTALLATION_SCOPE_ID,
          dayKey: input.dayKey,
          requests: 1,
        },
        update: { requests: { increment: 1 } },
      });

      return {
        allowed: true,
        userTokens,
        installationTokens,
      };
    });
  }

  async addTokenUsage(
    input: UsageRecordInput,
  ): Promise<{ userTokens: number; installationTokens: number }> {
    const inputTokens = BigInt(Math.max(0, Math.trunc(input.inputTokens)));
    const outputTokens = BigInt(Math.max(0, Math.trunc(input.outputTokens)));
    const cacheReadTokens = BigInt(
      Math.max(0, Math.trunc(input.cacheReadTokens ?? 0)),
    );

    return this.prisma.$transaction(async (tx) => {
      const userRow = await tx.aiUsageDaily.upsert({
        where: {
          scope_scopeId_dayKey: {
            scope: 'USER',
            scopeId: input.userId,
            dayKey: input.dayKey,
          },
        },
        create: {
          scope: 'USER',
          scopeId: input.userId,
          dayKey: input.dayKey,
          inputTokens,
          outputTokens,
          cacheReadTokens,
        },
        update: {
          inputTokens: { increment: inputTokens },
          outputTokens: { increment: outputTokens },
          cacheReadTokens: { increment: cacheReadTokens },
        },
      });
      const installationRow = await tx.aiUsageDaily.upsert({
        where: {
          scope_scopeId_dayKey: {
            scope: INSTALLATION_SCOPE,
            scopeId: INSTALLATION_SCOPE_ID,
            dayKey: input.dayKey,
          },
        },
        create: {
          scope: INSTALLATION_SCOPE,
          scopeId: INSTALLATION_SCOPE_ID,
          dayKey: input.dayKey,
          inputTokens,
          outputTokens,
          cacheReadTokens,
        },
        update: {
          inputTokens: { increment: inputTokens },
          outputTokens: { increment: outputTokens },
          cacheReadTokens: { increment: cacheReadTokens },
        },
      });

      return {
        userTokens: usageToTokens(userRow),
        installationTokens: usageToTokens(installationRow),
      };
    });
  }

  async recordToolCall(record: ToolAuditRecord): Promise<AiToolCallAudit> {
    return this.prisma.aiToolCallAudit.create({
      data: {
        userId: record.userId,
        conversationId: record.conversationId ?? null,
        requestId: record.requestId,
        toolName: record.toolName,
        params: record.params ?? {},
        outcome: record.outcome,
        durationMs: Math.max(0, Math.trunc(record.durationMs)),
        errorCode: record.errorCode ?? null,
      },
    });
  }

  async purgeExpired(
    now: Date,
    opts: { auditRetentionDays: number; usageRetentionDays: number },
  ): Promise<{ conversations: number; audits: number; usage: number }> {
    const auditCutoff = new Date(
      now.getTime() - opts.auditRetentionDays * 24 * 60 * 60 * 1000,
    );
    const usageCutoff = new Date(
      now.getTime() - opts.usageRetentionDays * 24 * 60 * 60 * 1000,
    );
    const usageDayKey = usageCutoff.toISOString().slice(0, 10);

    const [conversations, audits, usage] = await this.prisma.$transaction([
      this.prisma.chatConversation.deleteMany({
        where: { expiresAt: { lte: now } },
      }),
      this.prisma.aiToolCallAudit.deleteMany({
        where: { createdAt: { lt: auditCutoff } },
      }),
      this.prisma.aiUsageDaily.deleteMany({
        where: { dayKey: { lt: usageDayKey } },
      }),
    ]);

    return {
      conversations: conversations.count,
      audits: audits.count,
      usage: usage.count,
    };
  }
}
