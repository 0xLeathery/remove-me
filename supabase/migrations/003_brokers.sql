-- Broker database migration
-- Creates brokers table with enums, full-text search, fuzzy matching, and RLS

-- Enable pg_trgm extension for fuzzy matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Create opt_out_method ENUM type
CREATE TYPE opt_out_method AS ENUM (
  'web_form',
  'email',
  'phone',
  'mail',
  'api',
  'login_required'
);

-- Create broker_category ENUM type
CREATE TYPE broker_category AS ENUM (
  'people_search',
  'marketing',
  'financial',
  'recruitment',
  'risk_mitigation'
);

-- Create brokers table
CREATE TABLE brokers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  category broker_category NOT NULL,
  opt_out_method opt_out_method NOT NULL,
  opt_out_url TEXT,
  opt_out_email TEXT,
  opt_out_phone TEXT,
  required_info JSONB NOT NULL DEFAULT '[]',
  verification_type TEXT CHECK (verification_type IN ('email', 'phone', 'captcha', 'document')),
  estimated_days INTEGER DEFAULT 30,
  difficulty TEXT CHECK (difficulty IN ('easy', 'medium', 'hard')),
  notes TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  california_registered BOOLEAN DEFAULT FALSE,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  -- Full-text search tsvector column with weighted fields
  fts tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(domain, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(notes, '')), 'C')
  ) STORED
);

-- Create indexes for search performance
-- GIN index on fts for full-text search
CREATE INDEX idx_brokers_fts ON brokers USING GIN (fts);

-- GIN index on name with gin_trgm_ops for fuzzy matching
CREATE INDEX idx_brokers_name_trgm ON brokers USING GIN (name gin_trgm_ops);

-- B-tree indexes for common filters
CREATE INDEX idx_brokers_category ON brokers (category);
CREATE INDEX idx_brokers_opt_out_method ON brokers (opt_out_method);
CREATE INDEX idx_brokers_is_active ON brokers (is_active);

-- Fuzzy search RPC function
CREATE OR REPLACE FUNCTION search_brokers_fuzzy(
  search_term TEXT,
  similarity_threshold FLOAT DEFAULT 0.3
)
RETURNS TABLE (
  id UUID,
  name TEXT,
  domain TEXT,
  category broker_category,
  opt_out_method opt_out_method,
  opt_out_url TEXT,
  opt_out_email TEXT,
  opt_out_phone TEXT,
  required_info JSONB,
  verification_type TEXT,
  estimated_days INTEGER,
  difficulty TEXT,
  notes TEXT,
  is_active BOOLEAN,
  california_registered BOOLEAN,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  similarity_score FLOAT
) AS $$
BEGIN
  -- Set the similarity threshold for pg_trgm
  PERFORM set_limit(similarity_threshold);

  RETURN QUERY
  SELECT
    b.id,
    b.name,
    b.domain,
    b.category,
    b.opt_out_method,
    b.opt_out_url,
    b.opt_out_email,
    b.opt_out_phone,
    b.required_info,
    b.verification_type,
    b.estimated_days,
    b.difficulty,
    b.notes,
    b.is_active,
    b.california_registered,
    b.last_verified_at,
    b.created_at,
    b.updated_at,
    GREATEST(
      similarity(b.name, search_term),
      similarity(b.domain, search_term)
    ) AS similarity_score
  FROM brokers b
  WHERE
    b.is_active = TRUE
    AND (
      b.name % search_term
      OR b.domain % search_term
      OR b.name ILIKE '%' || search_term || '%'
      OR b.domain ILIKE '%' || search_term || '%'
    )
  ORDER BY similarity_score DESC
  LIMIT 20;
END;
$$ LANGUAGE plpgsql STABLE;

-- Enable RLS on brokers table
ALTER TABLE brokers ENABLE ROW LEVEL SECURITY;

-- RLS policy: authenticated users can read all brokers (shared data)
CREATE POLICY "Authenticated users can read brokers"
  ON brokers FOR SELECT
  TO authenticated
  USING (TRUE);

-- No INSERT/UPDATE/DELETE policies - admin only via service role

-- Add updated_at trigger (reuses function from 001_profiles.sql)
CREATE TRIGGER brokers_updated_at
  BEFORE UPDATE ON brokers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
