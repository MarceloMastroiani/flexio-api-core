import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { AiChatConfig } from './config/ai-chat.config';
import type { AiChatBlock, AiChatSseEvent } from './dto/ai-chat-sse-event.type';
import { LLM_PROVIDER } from './llm/llm-provider.token';
import type { LlmProvider } from './llm/llm-provider.interface';
import {
  LlmProviderError,
  type LlmContentBlock,
  type LlmMessage,
  type LlmStopReason,
  type LlmUsage,
} from './llm/llm.types';
import { buildSystemPrompt } from './prompts/system-prompt';
import { toolTimeoutError, toolToErrorMessage } from './tools/tool-errors-map';
import { sanitizeAuditParams } from './tools/helpers/pii-mask.helper';
import { ToolInputError } from './tools/tool.errors';
import { ToolRegistry } from './tools/tool.registry';
import type { ToolContext, ToolExecutionResult } from './tools/tool.types';
import type { ToolAuditRecord } from './ai-chat.repository';
import { MAX_PARALLEL_TOOLS } from './tools/tool.constants';

export type OrchestratorFinishReason =
  | 'completed'
  | 'max_iterations'
  | 'aborted'
  | 'error';

export interface OrchestratorRunInput {
  user: AuthenticatedUser;
  userId: string;
  conversationId: string;
  requestId: string;
  messages: LlmMessage[];
  signal: AbortSignal;
  emit: (event: AiChatSseEvent) => void;
  onUsage?: ((usage: LlmUsage) => boolean | Promise<boolean>) | undefined;
  onToolAudit?: ((record: ToolAuditRecord) => void | Promise<void>) | undefined;
}

export interface OrchestratorResult {
  finishReason: OrchestratorFinishReason;
  content: LlmContentBlock[];
  text: string;
  blocks: AiChatBlock[];
  inputTokens: number;
  outputTokens: number;
}

interface ExecutedTool {
  llmBlock: Extract<LlmContentBlock, { type: 'tool_result' }>;
  blocks: AiChatBlock[];
  truncated: boolean;
}

type ToolUseBlock = Extract<LlmContentBlock, { type: 'tool_use' }>;

@Injectable()
export class AiChatOrchestrator {
  private readonly logger = new Logger(AiChatOrchestrator.name);

  constructor(
    private readonly config: AiChatConfig,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly registry: ToolRegistry,
  ) {}

  async run(input: OrchestratorRunInput): Promise<OrchestratorResult> {
    const startedAt = Date.now();
    let messages = [...input.messages];
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let lastContent: LlmContentBlock[] = [];
    const allBlocks: AiChatBlock[] = [];

    const finish = (
      finishReason: OrchestratorFinishReason,
      content: LlmContentBlock[] = lastContent,
    ): OrchestratorResult => ({
      finishReason,
      content,
      text: content
        .filter(
          (block): block is Extract<LlmContentBlock, { type: 'text' }> =>
            block.type === 'text',
        )
        .map((block) => block.text)
        .join('\n')
        .trim(),
      blocks: allBlocks,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
    });

    for (
      let iteration = 0;
      iteration < this.config.maxIterations;
      iteration++
    ) {
      if (input.signal.aborted) return finish('aborted');
      if (Date.now() - startedAt >= this.config.requestTimeoutMs) {
        input.emit({
          type: 'error',
          data: {
            code: 'REQUEST_TIMEOUT',
            message: 'La consulta tardó demasiado. Probá de nuevo.',
            retryable: true,
          },
        });
        return finish('error');
      }

      let assistantContent: LlmContentBlock[] = [];
      let stopReason: LlmStopReason = 'other';
      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };

      try {
        for await (const event of this.llm.stream({
          system: buildSystemPrompt({
            timezone: this.config.businessTimezone,
            currency: 'ARS',
          }),
          messages,
          tools: this.registry.toLlmTools(),
          maxOutputTokens: this.config.maxOutputTokens,
          signal: input.signal,
          metadata: {
            userId: input.userId,
            conversationId: input.conversationId,
            requestId: input.requestId,
          },
        })) {
          if (event.type === 'text_delta') {
            input.emit({ type: 'text_delta', data: { text: event.text } });
          } else {
            assistantContent = event.content;
            stopReason = event.stopReason;
            usage = event.usage;
          }
        }
      } catch (error) {
        if (
          input.signal.aborted ||
          (error instanceof LlmProviderError && error.code === 'ABORTED')
        ) {
          return finish('aborted');
        }
        const providerError =
          error instanceof LlmProviderError
            ? error
            : new LlmProviderError(
                'PROVIDER_ERROR',
                'No se pudo completar la consulta con el proveedor de IA.',
                false,
              );
        input.emit({
          type: 'error',
          data: {
            code: providerError.code,
            message: providerError.message,
            retryable: providerError.retryable,
          },
        });
        return finish('error');
      }

      if (input.signal.aborted) return finish('aborted');

      lastContent = assistantContent;
      totalInputTokens += usage.inputTokens;
      totalOutputTokens += usage.outputTokens;

      try {
        if (input.onUsage) {
          const withinBudget = await input.onUsage(usage);
          if (!withinBudget) {
            input.emit({
              type: 'error',
              data: {
                code: 'BUDGET_EXCEEDED',
                message:
                  'Se alcanzó el límite diario de uso del asistente. Reintentá mañana.',
                retryable: false,
              },
            });
            return finish('error');
          }
        }
      } catch (error) {
        this.logger.warn(
          `No se pudo registrar el uso de tokens: ${
            error instanceof Error ? error.name : 'unknown'
          }`,
        );
      }

      if (totalOutputTokens > this.config.maxTotalOutputTokens) {
        input.emit({
          type: 'error',
          data: {
            code: 'OUTPUT_TOKEN_LIMIT',
            message:
              'La respuesta superó el límite de tokens permitido. Probá una pregunta más específica.',
            retryable: true,
          },
        });
        return finish('error');
      }

      if (stopReason === 'max_tokens') {
        input.emit({
          type: 'error',
          data: {
            code: 'MAX_OUTPUT_TOKENS',
            message:
              'La respuesta alcanzó el límite de longitud. Probá una pregunta más específica.',
            retryable: true,
          },
        });
        return finish('error');
      }

      if (stopReason !== 'tool_use') {
        return finish('completed');
      }

      const toolUses = assistantContent.filter(
        (block): block is ToolUseBlock => block.type === 'tool_use',
      );
      if (toolUses.length === 0) {
        return finish('completed');
      }

      // El mensaje assistant se reenvía sin modificar (texto + tool_use).
      messages = [
        ...messages,
        { role: 'assistant', content: assistantContent },
      ];

      for (const toolUse of toolUses) {
        input.emit({
          type: 'tool_started',
          data: {
            toolUseId: toolUse.id,
            name: toolUse.name,
            label: this.registry.has(toolUse.name)
              ? this.registry.get(toolUse.name).label
              : 'Ejecutando consulta',
          },
        });
      }

      const executed = await this.executeToolsParallel(toolUses, input);

      messages = [
        ...messages,
        {
          role: 'user',
          content: executed.map((item) => item.llmBlock),
        },
      ];

      const turnBlocks = executed.flatMap((item) => item.blocks);
      if (turnBlocks.length > 0) {
        allBlocks.push(...turnBlocks);
        input.emit({ type: 'blocks', data: { blocks: turnBlocks } });
      }
    }

    input.emit({
      type: 'error',
      data: {
        code: 'MAX_ITERATIONS',
        message:
          'La consulta requiere demasiados pasos. Probá ser más específico.',
        retryable: true,
      },
    });
    return finish('max_iterations');
  }

  private async executeToolsParallel(
    toolUses: ToolUseBlock[],
    input: OrchestratorRunInput,
  ): Promise<ExecutedTool[]> {
    const results = new Array<ExecutedTool>(toolUses.length);
    let nextIndex = 0;
    const workerCount = Math.min(MAX_PARALLEL_TOOLS, toolUses.length);

    const worker = async (): Promise<void> => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= toolUses.length) return;
        const toolUse = toolUses[index];
        if (!toolUse) return;
        results[index] = await this.executeTool(toolUse, input);
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  private async executeTool(
    toolUse: ToolUseBlock,
    input: OrchestratorRunInput,
  ): Promise<ExecutedTool> {
    const startedAt = Date.now();
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error('TOOL_TIMEOUT'));
    }, this.config.toolTimeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    let result: ToolExecutionResult | undefined;
    let errorCode: string | null = null;
    let errorMessage = '';

    try {
      const combinedSignal = AbortSignal.any([
        input.signal,
        timeoutController.signal,
      ]);
      const ctx: ToolContext = {
        user: input.user,
        timezone: this.config.businessTimezone,
        now: new Date(),
        signal: combinedSignal,
        requestId: input.requestId,
        conversationId: input.conversationId,
        scope: { role: 'ADMIN' },
      };
      result = await this.registry.execute(toolUse.name, toolUse.input, ctx);
    } catch (error) {
      if (timeoutController.signal.aborted && !input.signal.aborted) {
        errorCode = 'TOOL_TIMEOUT';
        errorMessage = toolTimeoutError();
      } else if (error instanceof ToolInputError) {
        errorCode = error.code;
        errorMessage = error.message;
      } else {
        errorCode = 'TOOL_ERROR';
        errorMessage = toolToErrorMessage();
      }
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - startedAt;
    const outcome: 'ok' | 'error' = result ? 'ok' : 'error';

    if (result) {
      input.emit({
        type: 'tool_result_summary',
        data: {
          toolUseId: toolUse.id,
          name: toolUse.name,
          status: 'ok',
          summary: result.summary,
          durationMs,
          truncated: result.truncated,
        },
      });
    } else {
      input.emit({
        type: 'tool_result_summary',
        data: {
          toolUseId: toolUse.id,
          name: toolUse.name,
          status: 'error',
          summary: errorMessage,
          durationMs,
          truncated: false,
        },
      });
    }

    if (input.onToolAudit) {
      try {
        await input.onToolAudit({
          userId: input.userId,
          conversationId: input.conversationId,
          requestId: input.requestId,
          toolName: toolUse.name,
          params: sanitizeAuditParams(toolUse.input),
          outcome,
          durationMs,
          errorCode,
        });
      } catch (error) {
        this.logger.warn(
          `No se pudo auditar tool call: ${
            error instanceof Error ? error.name : 'unknown'
          }`,
        );
      }
    }

    if (result) {
      return {
        llmBlock: {
          type: 'tool_result',
          toolUseId: toolUse.id,
          content: JSON.stringify({
            data: result.data,
            truncated: result.truncated,
          }),
        },
        blocks: result.blocks ?? [],
        truncated: result.truncated,
      };
    }

    return {
      llmBlock: {
        type: 'tool_result',
        toolUseId: toolUse.id,
        content: JSON.stringify({
          error: errorMessage,
          code: errorCode ?? 'TOOL_ERROR',
        }),
        isError: true,
      },
      blocks: [],
      truncated: false,
    };
  }
}
