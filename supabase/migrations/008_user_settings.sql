-- User settings migration
-- Creates user_settings table for storing review preferences

-- Create user_settings table
CREATE TABLE user_settings (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  require_review BOOLEAN DEFAULT FALSE,
  auto_approve_threshold FLOAT DEFAULT 0.90,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT valid_threshold CHECK (
    auto_approve_threshold >= 0.5 AND auto_approve_threshold <= 1.0
  )
);

-- Enable RLS
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

-- RLS policies: users can only access their own settings
CREATE POLICY "Users can view own settings"
  ON user_settings FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own settings"
  ON user_settings FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own settings"
  ON user_settings FOR UPDATE
  USING (auth.uid() = id);

-- Add updated_at trigger (reuses function from 001_profiles.sql)
CREATE TRIGGER user_settings_updated_at
  BEFORE UPDATE ON user_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Note: Settings are created on-demand via upsert pattern in API, not via trigger.
