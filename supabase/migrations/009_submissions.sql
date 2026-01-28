-- Submissions migration
-- Creates submissions table for tracking opt-out form submission state
-- Supports retry logic, status tracking, and user cancellation

-- Status enum for submission lifecycle
CREATE TYPE submission_status AS ENUM (
  'pending',     -- Queued but not started
  'submitting',  -- Currently being processed
  'success',     -- Successfully submitted
  'failed',      -- Failed after all retries
  'cancelled'    -- User cancelled
);

-- Submissions table
CREATE TABLE submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  approach_id UUID NOT NULL REFERENCES removal_approaches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status submission_status NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  submitted_at TIMESTAMPTZ,
  next_retry_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(approach_id, user_id)  -- One active submission per approach per user
);

-- Indexes for common query patterns
CREATE INDEX idx_submissions_user_id ON submissions (user_id);
CREATE INDEX idx_submissions_status ON submissions (status);
CREATE INDEX idx_submissions_approach_id ON submissions (approach_id);

-- Enable RLS
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;

-- RLS policies: Users can only access their own submissions
CREATE POLICY "Users can view own submissions"
  ON submissions FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Users can insert own submissions"
  ON submissions FOR INSERT
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own submissions"
  ON submissions FOR UPDATE
  USING (user_id = auth.uid());

-- No DELETE policy - submissions are preserved for audit trail

-- Updated_at trigger (reuses function from 001_profiles.sql)
CREATE TRIGGER submissions_updated_at
  BEFORE UPDATE ON submissions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
