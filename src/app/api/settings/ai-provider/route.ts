/**
 * AI Provider Settings API
 * GET: Returns current settings (without decrypted key)
 * POST: Saves provider and encrypted API key
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { encrypt } from '@/lib/crypto/encryption';
import { deriveKey } from '@/lib/crypto/key-derivation';
import { z } from 'zod';
import type { AiSettingsRow } from '@/types/ai';
import { settingsRowToSettings } from '@/lib/ai/types';

const ProviderConfigSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'google', 'ollama']),
  apiKey: z.string().optional(), // Optional for Ollama
  ollamaBaseUrl: z.string().url().optional(),
  modelOverride: z.string().optional(),
});

// Helper: base64 conversion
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

/**
 * GET /api/settings/ai-provider
 * Returns current AI settings without exposing decrypted API key.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: settings, error } = await supabase
    .from('ai_settings')
    .select('*')
    .eq('user_id', user.id)
    .single();

  if (error && error.code !== 'PGRST116') { // PGRST116 = no rows
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 });
  }

  if (!settings) {
    return NextResponse.json({ settings: null });
  }

  return NextResponse.json({
    settings: settingsRowToSettings(settings as AiSettingsRow),
  });
}

/**
 * POST /api/settings/ai-provider
 * Saves AI provider configuration with encrypted API key.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Parse and validate request body
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parseResult = ProviderConfigSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json({
      error: 'Validation failed',
      details: parseResult.error.flatten(),
    }, { status: 400 });
  }

  const { provider, apiKey, ollamaBaseUrl, modelOverride } = parseResult.data;

  // Get user's encryption salt
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('encryption_salt')
    .eq('id', user.id)
    .single();

  if (profileError || !profile?.encryption_salt) {
    return NextResponse.json({
      error: 'Profile not initialized. Complete onboarding first.',
    }, { status: 400 });
  }

  // Check if settings already exist (for update case)
  const { data: existingSettings } = await supabase
    .from('ai_settings')
    .select('encrypted_api_key, api_key_iv')
    .eq('user_id', user.id)
    .single();

  // Encrypt API key if provided, otherwise keep existing
  let encryptedKey = existingSettings?.encrypted_api_key || null;
  let keyIv = existingSettings?.api_key_iv || null;

  if (apiKey && provider !== 'ollama') {
    const saltBytes = base64ToUint8Array(profile.encryption_salt);
    const key = await deriveKey(user.id, saltBytes);
    const encrypted = await encrypt(apiKey, key);
    encryptedKey = encrypted.ciphertext;
    keyIv = encrypted.iv;
  } else if (provider === 'ollama') {
    // Clear API key for Ollama
    encryptedKey = null;
    keyIv = null;
  }

  // Upsert AI settings
  const { error: upsertError } = await supabase
    .from('ai_settings')
    .upsert({
      user_id: user.id,
      provider,
      encrypted_api_key: encryptedKey,
      api_key_iv: keyIv,
      ollama_base_url: provider === 'ollama' ? (ollamaBaseUrl || 'http://localhost:11434') : null,
      model_override: modelOverride || null,
      updated_at: new Date().toISOString(),
    }, {
      onConflict: 'user_id',
    });

  if (upsertError) {
    console.error('Failed to save AI settings:', upsertError);
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
