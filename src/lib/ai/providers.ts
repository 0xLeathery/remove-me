/**
 * AI Provider Registry
 * Creates provider instances with decrypted API keys from user settings.
 */

import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOllama } from 'ollama-ai-provider-v2';
import { decrypt } from '@/lib/crypto/encryption';
import { deriveKey } from '@/lib/crypto/key-derivation';
import type { AiProvider } from './types';

// Default models per provider
const DEFAULT_MODELS: Record<AiProvider, string> = {
  anthropic: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o',
  google: 'gemini-2.5-flash',
  ollama: 'llava:13b', // Vision-capable for screenshot fallback
};

export interface ProviderConfig {
  provider: AiProvider;
  encryptedApiKey: { ciphertext: string; iv: string } | null;
  userId: string;
  encryptionSalt: string;
  ollamaBaseUrl?: string;
  modelOverride?: string;
}

/**
 * Creates an AI provider instance with decrypted API key.
 * Throws if API key is required but not configured.
 */
export async function createProvider(config: ProviderConfig) {
  const {
    provider,
    encryptedApiKey,
    userId,
    encryptionSalt,
    ollamaBaseUrl = 'http://localhost:11434',
  } = config;

  // Ollama doesn't require API key
  if (provider === 'ollama') {
    return createOllama({ baseURL: ollamaBaseUrl });
  }

  // Other providers require API key
  if (!encryptedApiKey) {
    throw new Error(`API key not configured for ${provider}`);
  }

  // Decrypt API key
  const saltBytes = base64ToUint8Array(encryptionSalt);
  const key = await deriveKey(userId, saltBytes);
  const apiKey = await decrypt(encryptedApiKey, key);

  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey });
    case 'openai':
      return createOpenAI({ apiKey });
    case 'google':
      return createGoogleGenerativeAI({ apiKey });
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

/**
 * Gets the model instance for a provider.
 * Uses modelOverride if provided, otherwise default model.
 */
export function getModel(
  providerInstance: ReturnType<typeof createAnthropic> | ReturnType<typeof createOpenAI> | ReturnType<typeof createGoogleGenerativeAI> | ReturnType<typeof createOllama>,
  provider: AiProvider,
  modelOverride?: string
) {
  const modelId = modelOverride || DEFAULT_MODELS[provider];

  // Each provider has different method to get model
  switch (provider) {
    case 'anthropic':
      return (providerInstance as ReturnType<typeof createAnthropic>)(modelId);
    case 'openai':
      return (providerInstance as ReturnType<typeof createOpenAI>)(modelId);
    case 'google':
      return (providerInstance as ReturnType<typeof createGoogleGenerativeAI>)(modelId);
    case 'ollama':
      return (providerInstance as ReturnType<typeof createOllama>)(modelId);
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

/**
 * Returns the default model ID for a provider.
 */
export function getDefaultModel(provider: AiProvider): string {
  return DEFAULT_MODELS[provider];
}

// Helper: base64 to Uint8Array
function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
