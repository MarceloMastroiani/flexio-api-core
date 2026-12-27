import type { LlmStreamEvent, LlmStreamRequest } from './llm.types';

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent>;
}
