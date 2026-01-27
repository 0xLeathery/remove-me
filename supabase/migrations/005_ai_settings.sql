-- AI settings migration
-- Creates ai_settings table for user AI provider configuration with encrypted API key storage

-- Create ai_settings table
CREATE TABLE ai_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('anthropic', 'openai', 'google', 'ollama')),
  encrypted_api_key TEXT,  -- NULL for ollama (local model)
  api_key_iv TEXT,         -- NULL for ollama
  ollama_base_url TEXT DEFAULT 'http://localhost:11434',
  model_override TEXT,     -- Optional custom model name
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id)          -- One settings row per user
);

-- Create index on user_id for lookup performance
CREATE INDEX idx_ai_settings_user_id ON ai_settings (user_id);

-- Enable RLS
ALTER TABLE ai_settings ENABLE ROW LEVEL SECURITY;

-- RLS policy: Users can view their own settings
CREATE POLICY "Users can view own ai_settings"
  ON ai_settings FOR SELECT
  USING (user_id = auth.uid());

-- RLS policy: Users can insert their own settings
CREATE POLICY "Users can insert own ai_settings"
  ON ai_settings FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- RLS policy: Users can update their own settings
CREATE POLICY "Users can update own ai_settings"
  ON ai_settings FOR UPDATE
  USING (user_id = auth.uid());

-- No DELETE policy - settings persist (update to change, never delete)

-- Add updated_at trigger (reuses function from 001_profiles.sql)
CREATE TRIGGER ai_settings_updated_at
  BEFORE UPDATE ON ai_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
