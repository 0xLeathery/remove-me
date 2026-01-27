-- Removal status migration
-- Adds status enum and tracking columns to removal_approaches for review workflow

-- Create removal_status enum
CREATE TYPE removal_status AS ENUM (
  'pending_review',
  'approved',
  'rejected',
  'skipped'
);

-- Add status column to removal_approaches
ALTER TABLE removal_approaches
ADD COLUMN status removal_status DEFAULT 'pending_review';

-- Migrate existing data based on is_approved flag
UPDATE removal_approaches
SET status = CASE
  WHEN is_approved = true THEN 'approved'::removal_status
  ELSE 'pending_review'::removal_status
END;

-- Add timestamp columns for status tracking
ALTER TABLE removal_approaches
ADD COLUMN rejected_at TIMESTAMPTZ,
ADD COLUMN skipped_at TIMESTAMPTZ;

-- Create index for status queries
CREATE INDEX idx_removal_approaches_status ON removal_approaches (status);

-- Note: Keep is_approved column for backward compatibility with existing code.
-- The status column becomes the source of truth going forward.
