import { describe, expect, it } from 'vitest';
import type { AiChatConfig } from '../config/ai-chat.config';
import { AnthropicLlmProvider } from './anthropic-llm.provider';
import { createLlmProvider } from './llm-provider.factory';
import type { LlmProviderName } from './llm.types';
import { OpenAiCompatibleLlmProvider } from './openai-compatible-llm.provider';

function makeConfig(
  provider: LlmProviderName,
  overrides: Record<string, unknown> = {},
): AiChatConfig {
  return {
    provider,
    apiKey: 'sk-test-fake-1234567890abcdef',
    baseUrl: undefined,
    model: `${provider}-model`,
    providerMaxRetries: 0,
    providerTimeoutMs: 1000,
    providerStreamIdleTimeoutMs: 1000,
    ...overrides,
  } as unknown as AiChatConfig;
}

describe('createLlmProvider', () => {
  it('crea AnthropicLlmProvider para anthropic', () => {
    const provider = createLlmProvider(makeConfig('anthropic'));
    expect(provider).toBeInstanceOf(AnthropicLlmProvider);
    expect(provider.name).toBe('anthropic');
    expect(provider.model).toBe('anthropic-model');
  });

  it.each(['openai', 'openrouter', 'gemini', 'deepseek'] as const)(
    'crea OpenAiCompatibleLlmProvider para %s',
    (name) => {
      const provider = createLlmProvider(makeConfig(name));
      expect(provider).toBeInstanceOf(OpenAiCompatibleLlmProvider);
      expect(provider.name).toBe(name);
      expect(provider.model).toBe(`${name}-model`);
    },
  );

  it('propaga el error de clave faltante según el proveedor', () => {
    expect(() =>
      createLlmProvider(makeConfig('gemini', { apiKey: undefined })),
    ).toThrow(/GEMINI_API_KEY/);
    expect(() =>
      createLlmProvider(makeConfig('anthropic', { apiKey: undefined })),
    ).toThrow(/ANTHROPIC_API_KEY/);
  });
});
