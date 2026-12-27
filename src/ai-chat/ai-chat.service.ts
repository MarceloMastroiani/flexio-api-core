import { randomUUID } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DateTime } from 'luxon';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { AiChatConfig } from './config/ai-chat.config';
import type {
  ChatHistoryItemDto,
  SendChatMessageDto,
} from './dto/send-chat-message.dto';
import type { AiChatSseEvent } from './dto/ai-chat-sse-event.type';
import { AiChatOrchestrator } from './ai-chat.orchestrator';
import { AiChatRepository } from './ai-chat.repository';
import { createAiChatRateLimitException } from './errors/ai-chat-errors';
import type { LlmMessage, LlmUsage } from './llm/llm.types';

const MAX_HISTORY_CHARS = 12_000;
const MAX_TITLE_CHARS = 80;

export interface PreparedChat {
  conversationId: string;
  messageId: string;
  requestId: string;
  messages: LlmMessage[];
  dayKey: string;
  releaseSlot: () => void;
}

export interface RunPreparedChatInput {
  user: AuthenticatedUser;
  prepared: PreparedChat;
  signal: AbortSignal;
  emit: (event: AiChatSseEvent) => void;
}

@Injectable()
export class AiChatService {
  private readonly logger = new Logger(AiChatService.name);
  private readonly activeStreams = new Map<string, number>();

  constructor(
    private readonly config: AiChatConfig,
    private readonly repository: AiChatRepository,
    private readonly orchestrator: AiChatOrchestrator,
  ) {}

  private retryAfterUntilMidnight(): number {
    const now = DateTime.now().setZone(this.config.businessTimezone);
    const endOfDay = now.endOf('day');
    return Math.max(1, Math.ceil(endOfDay.diff(now, 'seconds').seconds));
  }

  private releaseSlotFactory(userId: string): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = this.activeStreams.get(userId) ?? 0;
      if (current <= 1) {
        this.activeStreams.delete(userId);
      } else {
        this.activeStreams.set(userId, current - 1);
      }
    };
  }

  private sanitizeHistory(
    history: ChatHistoryItemDto[] | undefined,
  ): ChatHistoryItemDto[] {
    const source = history ?? [];
    const alternating: ChatHistoryItemDto[] = [];
    let expected: 'user' | 'assistant' = 'user';
    for (const item of source) {
      if (item.role !== expected) continue;
      alternating.push(item);
      expected = expected === 'user' ? 'assistant' : 'user';
    }

    const selected: ChatHistoryItemDto[] = [];
    let chars = 0;
    for (let i = alternating.length - 1; i >= 0; i--) {
      const item = alternating[i];
      if (!item) continue;
      if (selected.length >= this.config.maxHistoryMessages) break;
      if (chars + item.content.length > MAX_HISTORY_CHARS) break;
      selected.unshift(item);
      chars += item.content.length;
    }

    while (selected.length > 0 && selected[0]?.role !== 'user') {
      selected.shift();
    }
    return selected;
  }

  private toLlmMessages(history: ChatHistoryItemDto[]): LlmMessage[] {
    return history.map((item) => ({
      role: item.role,
      content: [{ type: 'text', text: item.content }],
    }));
  }

  private titleFromMessage(message: string): string {
    const clean = message.replace(/\s+/g, ' ').trim();
    return clean.length > MAX_TITLE_CHARS
      ? `${clean.slice(0, MAX_TITLE_CHARS - 1)}…`
      : clean;
  }

  private expiresAt(): Date {
    return new Date(
      Date.now() + this.config.conversationRetentionDays * 24 * 60 * 60 * 1000,
    );
  }

  async prepareChat(
    user: AuthenticatedUser,
    dto: SendChatMessageDto,
  ): Promise<PreparedChat> {
    const active = this.activeStreams.get(user.userId) ?? 0;
    if (active >= this.config.maxActiveStreamsPerUser) {
      throw createAiChatRateLimitException(
        'ACTIVE_STREAM',
        'Ya tenés una consulta en curso. Esperá a que termine antes de enviar otra.',
        1,
      );
    }
    this.activeStreams.set(user.userId, active + 1);
    const releaseSlot = this.releaseSlotFactory(user.userId);

    try {
      const now = DateTime.now().setZone(this.config.businessTimezone);
      const dayKey = now.toISODate() ?? now.toUTC().toISODate()!;
      const retryAfterSeconds = this.retryAfterUntilMidnight();

      const reservation = await this.repository.reserveDailyBudget({
        userId: user.userId,
        dayKey,
        maxRequestsPerUser: this.config.dailyBudgetRequestsPerUser,
        maxRequestsInstallation: this.config.dailyBudgetRequestsInstallation,
        maxTokensPerUser: this.config.dailyBudgetTokensPerUser,
        maxTokensInstallation: this.config.dailyBudgetTokensInstallation,
      });
      if (!reservation.allowed) {
        const scopeText =
          reservation.reason === 'INSTALLATION'
            ? 'de la instalación'
            : 'de tu usuario';
        throw createAiChatRateLimitException(
          'DAILY_BUDGET_EXCEEDED',
          `Se alcanzó el límite diario ${scopeText} de consultas. Reintentá después de las 00:00 (${this.config.businessTimezone}).`,
          retryAfterSeconds,
        );
      }

      const requestId = randomUUID();
      const messageId = randomUUID();
      let conversationId: string;
      let history: ChatHistoryItemDto[];

      if (this.config.persistenceEnabled) {
        const expiresAt = this.expiresAt();
        if (dto.conversationId) {
          const conversation = await this.repository.findConversationForUser(
            dto.conversationId,
            user.userId,
          );
          if (!conversation) {
            throw new NotFoundException({
              statusCode: 404,
              code: 'CONVERSATION_NOT_FOUND',
              message: 'Conversación no encontrada',
            });
          }
          conversationId = conversation.id;
          const stored = await this.repository.getRecentMessages(
            conversationId,
            this.config.maxHistoryMessages,
          );
          history = stored
            .filter(
              (row): row is typeof row & { role: 'user' | 'assistant' } =>
                row.role === 'user' || row.role === 'assistant',
            )
            .map((row) => ({ role: row.role, content: row.content }));
          history = this.sanitizeHistory(history);
        } else {
          const conversation = await this.repository.createConversation(
            user.userId,
            this.titleFromMessage(dto.message),
            expiresAt,
          );
          conversationId = conversation.id;
          history = this.sanitizeHistory(dto.history);
        }

        await this.repository.appendMessage({
          conversationId,
          role: 'user',
          content: dto.message,
          status: 'completed',
          expiresAt,
        });
      } else {
        conversationId = dto.conversationId ?? randomUUID();
        history = this.sanitizeHistory(dto.history);
      }

      const messages: LlmMessage[] = [
        ...this.toLlmMessages(history),
        { role: 'user', content: [{ type: 'text', text: dto.message }] },
      ];

      return {
        conversationId,
        messageId,
        requestId,
        messages,
        dayKey,
        releaseSlot,
      };
    } catch (error) {
      releaseSlot();
      throw error;
    }
  }

  async runPreparedChat(input: RunPreparedChatInput): Promise<void> {
    const { user, prepared, signal } = input;
    const { conversationId, messageId, requestId, dayKey } = prepared;
    let streamedText = '';

    const trackedEmit = (event: AiChatSseEvent): void => {
      if (event.type === 'text_delta') {
        streamedText += event.data.text;
      }
      input.emit(event);
    };

    trackedEmit({
      type: 'start',
      data: { conversationId, requestId, messageId },
    });

    let finishReason: 'completed' | 'max_iterations' | 'aborted' | 'error' =
      'error';
    let inputTokens = 0;
    let outputTokens = 0;
    let assistantText = '';
    let blocks: unknown[] = [];
    let persistedStatus: 'completed' | 'aborted' | 'error' = 'error';

    try {
      const result = await this.orchestrator.run({
        user,
        userId: user.userId,
        conversationId,
        requestId,
        messages: prepared.messages,
        signal,
        emit: trackedEmit,
        onUsage: async (usage: LlmUsage) => {
          const totals = await this.repository.addTokenUsage({
            userId: user.userId,
            dayKey,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            ...(usage.cacheReadInputTokens !== undefined
              ? { cacheReadTokens: usage.cacheReadInputTokens }
              : {}),
          });
          return (
            totals.userTokens <= this.config.dailyBudgetTokensPerUser &&
            totals.installationTokens <=
              this.config.dailyBudgetTokensInstallation
          );
        },
        onToolAudit: async (record) => {
          await this.repository.recordToolCall(record);
        },
      });

      finishReason = result.finishReason;
      inputTokens = result.inputTokens;
      outputTokens = result.outputTokens;
      assistantText = result.text || streamedText;
      blocks = result.blocks;
      persistedStatus =
        result.finishReason === 'completed'
          ? 'completed'
          : result.finishReason === 'aborted'
            ? 'aborted'
            : 'error';

      if (result.finishReason === 'aborted' && signal.aborted) {
        const reason: unknown = signal.reason;
        const isTimeout =
          reason instanceof Error && reason.message === 'REQUEST_TIMEOUT';
        if (isTimeout) {
          trackedEmit({
            type: 'error',
            data: {
              code: 'REQUEST_TIMEOUT',
              message: 'La consulta tardó demasiado. Probá de nuevo.',
              retryable: true,
            },
          });
        }
      }
    } catch (error) {
      this.logger.warn(
        `Fallo interno del orquestador AI: ${
          error instanceof Error ? error.name : 'unknown'
        }`,
      );
      trackedEmit({
        type: 'error',
        data: {
          code: 'INTERNAL_ERROR',
          message: 'No se pudo completar la consulta.',
          retryable: true,
        },
      });
      persistedStatus = 'error';
      finishReason = 'error';
    }

    if (this.config.persistenceEnabled) {
      try {
        await this.repository.appendMessage({
          conversationId,
          role: 'assistant',
          content: assistantText,
          blocks: blocks.length > 0 ? blocks : undefined,
          status: persistedStatus,
          model: this.config.model,
          inputTokens,
          outputTokens,
          expiresAt: this.expiresAt(),
        });
      } catch (error) {
        this.logger.warn(
          `No se pudo persistir la respuesta del asistente: ${
            error instanceof Error ? error.name : 'unknown'
          }`,
        );
      }
    }

    trackedEmit({
      type: 'done',
      data: {
        conversationId,
        messageId,
        finishReason,
        usage: { inputTokens, outputTokens },
      },
    });
  }

  private assertPersistenceEnabled(): void {
    if (!this.config.persistenceEnabled) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'PERSISTENCE_DISABLED',
        message: 'La persistencia de conversaciones no está habilitada.',
      });
    }
  }

  async listConversations(userId: string, limit: number, cursor?: string) {
    this.assertPersistenceEnabled();
    const result = await this.repository.listConversations(
      userId,
      Math.min(Math.max(limit, 1), 50),
      cursor,
    );
    return {
      items: result.items.map((item) => ({
        id: item.id,
        title: item.title,
        updatedAt: item.updatedAt.toISOString(),
        expiresAt: item.expiresAt.toISOString(),
      })),
      nextCursor: result.nextCursor,
    };
  }

  async getConversationMessages(id: string, userId: string) {
    this.assertPersistenceEnabled();
    const conversation = await this.repository.getConversationWithMessages(
      id,
      userId,
    );
    if (!conversation) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversación no encontrada',
      });
    }
    return {
      id: conversation.id,
      title: conversation.title,
      messages: conversation.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        blocks: message.blocks,
        status: message.status,
        createdAt: message.createdAt.toISOString(),
      })),
    };
  }

  async deleteConversation(id: string, userId: string): Promise<void> {
    this.assertPersistenceEnabled();
    const deleted = await this.repository.deleteConversationForUser(id, userId);
    if (deleted === 0) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'CONVERSATION_NOT_FOUND',
        message: 'Conversación no encontrada',
      });
    }
  }
}
