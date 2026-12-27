import type { LlmProvider } from '../../src/ai-chat/llm/llm-provider.interface';
import type {
  LlmContentBlock,
  LlmProviderError,
  LlmStopReason,
  LlmStreamEvent,
  LlmStreamRequest,
  LlmUsage,
} from '../../src/ai-chat/llm/llm.types';

export interface FakeLlmStep {
  textDeltas?: string[];
  content?: LlmContentBlock[];
  stopReason?: LlmStopReason;
  usage?: LlmUsage;
  error?: LlmProviderError;
  /** Si se define, espera el abort antes de emitir el evento final. */
  waitForAbort?: boolean;
}

/**
 * Provider determinístico para tests: nunca realiza llamadas de red.
 * Cada llamada consume el siguiente paso del guion.
 */
export class FakeLlmProvider implements LlmProvider {
  readonly name = 'fake';
  readonly model = 'fake-model';
  readonly calls: LlmStreamRequest[] = [];
  private readonly steps: FakeLlmStep[];

  constructor(steps: FakeLlmStep[] = []) {
    this.steps = [...steps];
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    this.calls.push(request);
    const step = this.steps.shift() ?? {};
    if (step.error) {
      throw step.error;
    }

    for (const text of step.textDeltas ?? []) {
      if (request.signal.aborted) return;
      yield { type: 'text_delta', text };
    }

    if (step.waitForAbort) {
      await new Promise<void>((resolve) => {
        if (request.signal.aborted) return resolve();
        request.signal.addEventListener('abort', () => resolve(), {
          once: true,
        });
      });
      return;
    }

    if (request.signal.aborted) return;

    yield {
      type: 'message_complete',
      stopReason: step.stopReason ?? 'end_turn',
      content: step.content ?? [
        { type: 'text', text: (step.textDeltas ?? []).join('') },
      ],
      usage: step.usage ?? { inputTokens: 10, outputTokens: 5 },
    };
  }
}
