-- Removal approaches migration
-- Creates removal_approaches and approach_versions tables for storing
-- broker-specific removal strategies with version history

-- Main approaches table (one active approach per broker)
CREATE TABLE removal_approaches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_id UUID NOT NULL REFERENCES brokers(id) ON DELETE CASCADE,
  removal_method TEXT NOT NULL CHECK (removal_method IN ('web_form', 'email', 'document_upload', 'phone', 'mail')),
  field_mappings JSONB NOT NULL DEFAULT '[]',
  submit_action JSONB NOT NULL,
  confidence FLOAT NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  notes TEXT,
  form_hash TEXT,           -- SHA-256 hash for change detection
  is_approved BOOLEAN DEFAULT FALSE,
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(broker_id)         -- One active approach per broker
);

-- Version history table
CREATE TABLE approach_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  approach_id UUID NOT NULL REFERENCES removal_approaches(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  field_mappings JSONB NOT NULL,
  submit_action JSONB NOT NULL,
  confidence FLOAT NOT NULL,
  notes TEXT,
  form_hash TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(approach_id, version_number)
);

-- Create indexes for removal_approaches
CREATE INDEX idx_removal_approaches_broker_id ON removal_approaches (broker_id);
CREATE INDEX idx_removal_approaches_is_approved ON removal_approaches (is_approved);
CREATE INDEX idx_removal_approaches_created_by ON removal_approaches (created_by);

-- Create index for approach_versions
CREATE INDEX idx_approach_versions_approach_id ON approach_versions (approach_id);

-- Enable RLS on both tables
ALTER TABLE removal_approaches ENABLE ROW LEVEL SECURITY;
ALTER TABLE approach_versions ENABLE ROW LEVEL SECURITY;

-- RLS policies for removal_approaches
-- All authenticated users can SELECT (shared community data)
CREATE POLICY "Authenticated users can read removal_approaches"
  ON removal_approaches FOR SELECT
  TO authenticated
  USING (TRUE);

-- Authenticated users can INSERT (create new approaches)
CREATE POLICY "Authenticated users can insert removal_approaches"
  ON removal_approaches FOR INSERT
  TO authenticated
  WITH CHECK (created_by = auth.uid());

-- Only creator can UPDATE their approaches
CREATE POLICY "Creator can update own removal_approaches"
  ON removal_approaches FOR UPDATE
  TO authenticated
  USING (created_by = auth.uid());

-- No DELETE policy - use soft delete via is_approved = false

-- RLS policies for approach_versions
-- All authenticated users can SELECT (read version history)
CREATE POLICY "Authenticated users can read approach_versions"
  ON approach_versions FOR SELECT
  TO authenticated
  USING (TRUE);

-- No direct INSERT policy for approach_versions - managed via trigger

-- Add updated_at trigger for removal_approaches (reuses function from 001_profiles.sql)
CREATE TRIGGER removal_approaches_updated_at
  BEFORE UPDATE ON removal_approaches
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Function to archive approach to versions on update
CREATE OR REPLACE FUNCTION archive_approach_version()
RETURNS TRIGGER AS $$
DECLARE
  next_version INTEGER;
BEGIN
  -- Get next version number
  SELECT COALESCE(MAX(version_number), 0) + 1 INTO next_version
  FROM approach_versions
  WHERE approach_id = OLD.id;

  -- Archive the old version
  INSERT INTO approach_versions (
    approach_id,
    version_number,
    field_mappings,
    submit_action,
    confidence,
    notes,
    form_hash
  ) VALUES (
    OLD.id,
    next_version,
    OLD.field_mappings,
    OLD.submit_action,
    OLD.confidence,
    OLD.notes,
    OLD.form_hash
  );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to archive on update
CREATE TRIGGER archive_approach_on_update
  BEFORE UPDATE ON removal_approaches
  FOR EACH ROW
  WHEN (
    OLD.field_mappings IS DISTINCT FROM NEW.field_mappings OR
    OLD.submit_action IS DISTINCT FROM NEW.submit_action OR
    OLD.confidence IS DISTINCT FROM NEW.confidence
  )
  EXECUTE FUNCTION archive_approach_version();
