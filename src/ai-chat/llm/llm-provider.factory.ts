import type { AiChatConfig } from '../config/ai-chat.config';
import { AnthropicLlmProvider } from './anthropic-llm.provider';
import type { LlmProvider } from './llm-provider.interface';
import { OpenAiCompatibleLlmProvider } from './openai-compatible-llm.provider';

export function createLlmProvider(config: AiChatConfig): LlmProvider {
  if (config.provider === 'anthropic') {
    return new AnthropicLlmProvider(config);
  }
  return new OpenAiCompatibleLlmProvider(config);
}
