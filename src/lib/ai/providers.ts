/**
 * AI Provider Registry
 * Creates provider instances using app-level API keys from environment variables.
 *
 * Configuration via .env.local:
 *   AI_PROVIDER=anthropic|openai|google|ollama (default: anthropic)
 *   ANTHROPIC_API_KEY=sk-ant-...
 *   OPENAI_API_KEY=sk-...
 *   GOOGLE_GENERATIVE_AI_API_KEY=...
 *   OLLAMA_BASE_URL=http://localhost:11434 (default)
 *   AI_MODEL_OVERRIDE=custom-model-name (optional)
 */

import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOllama } from 'ollama-ai-provider-v2';
import type { AiProvider } from './types';

// Default models per provider
const DEFAULT_MODELS: Record<AiProvider, string> = {
  anthropic: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o',
  google: 'gemini-2.5-flash',
  ollama: 'llava:13b', // Vision-capable for screenshot fallback
};

// Environment variable mapping for API keys
const API_KEY_ENV_VARS: Record<Exclude<AiProvider, 'ollama'>, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
};

/**
 * Gets the configured AI provider from environment.
 * Defaults to 'anthropic' if not set.
 */
export function getConfiguredProvider(): AiProvider {
  const provider = process.env.AI_PROVIDER as AiProvider | undefined;
  if (provider && ['anthropic', 'openai', 'google', 'ollama'].includes(provider)) {
    return provider;
  }
  return 'anthropic';
}

/**
 * Creates an AI provider instance using app-level API key from environment.
 * Throws if required API key is not configured.
 */
export function createProvider(provider?: AiProvider) {
  const selectedProvider = provider ?? getConfiguredProvider();
  const ollamaBaseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';

  // Ollama doesn't require API key
  if (selectedProvider === 'ollama') {
    return createOllama({ baseURL: ollamaBaseUrl });
  }

  // Get API key from environment
  const envVar = API_KEY_ENV_VARS[selectedProvider];
  const apiKey = process.env[envVar];

  if (!apiKey) {
    throw new Error(
      `API key not configured for ${selectedProvider}. ` +
      `Set ${envVar} in your environment variables.`
    );
  }

  switch (selectedProvider) {
    case 'anthropic':
      return createAnthropic({ apiKey });
    case 'openai':
      return createOpenAI({ apiKey });
    case 'google':
      return createGoogleGenerativeAI({ apiKey });
    default:
      throw new Error(`Unknown provider: ${selectedProvider}`);
  }
}

/**
 * Gets the model instance for the configured provider.
 * Uses AI_MODEL_OVERRIDE env var if set, otherwise default model.
 */
export function getModel(provider?: AiProvider) {
  const selectedProvider = provider ?? getConfiguredProvider();
  const providerInstance = createProvider(selectedProvider);
  const modelId = process.env.AI_MODEL_OVERRIDE || DEFAULT_MODELS[selectedProvider];

  switch (selectedProvider) {
    case 'anthropic':
      return (providerInstance as ReturnType<typeof createAnthropic>)(modelId);
    case 'openai':
      return (providerInstance as ReturnType<typeof createOpenAI>)(modelId);
    case 'google':
      return (providerInstance as ReturnType<typeof createGoogleGenerativeAI>)(modelId);
    case 'ollama':
      return (providerInstance as ReturnType<typeof createOllama>)(modelId);
    default:
      throw new Error(`Unknown provider: ${selectedProvider}`);
  }
}

/**
 * Returns the default model ID for a provider.
 */
export function getDefaultModel(provider: AiProvider): string {
  return DEFAULT_MODELS[provider];
}

/**
 * Checks if the AI provider is properly configured.
 * Returns { configured: true } or { configured: false, error: string }.
 */
export function checkProviderConfig(): { configured: boolean; error?: string; provider?: AiProvider } {
  const provider = getConfiguredProvider();

  if (provider === 'ollama') {
    return { configured: true, provider };
  }

  const envVar = API_KEY_ENV_VARS[provider];
  const apiKey = process.env[envVar];

  if (!apiKey) {
    return {
      configured: false,
      error: `Missing ${envVar} environment variable`,
      provider,
    };
  }

  return { configured: true, provider };
}
