/**
 * Migration 1: the full M1 schema (roadmap "Data model").
 *
 * Conventions:
 * - Row IDs are text (UUIDs made by the app) so a row's ID is known before
 *   its content is sealed: sealing binds the ciphertext to `table:rowId`.
 * - Anything personal lives only in a `sealed` column (see `src/lib/vault`).
 *   Every other column is plaintext and must never hold personal data.
 * - Timestamps are ISO 8601 strings in UTC.
 */
export const sql = `
CREATE TABLE vault_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  kdf TEXT NOT NULL,
  kdf_params TEXT NOT NULL,
  salt TEXT NOT NULL,
  wrapped_dek TEXT NOT NULL,
  recovery_wrapped_dek TEXT NOT NULL,
  key_version INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  jurisdiction TEXT NOT NULL,
  sealed TEXT NOT NULL,
  onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE identifiers (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('email', 'phone', 'address', 'former_name')),
  sealed TEXT NOT NULL,
  is_contact_mailbox INTEGER NOT NULL DEFAULT 0 CHECK (is_contact_mailbox IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX identifiers_profile_id ON identifiers (profile_id);

CREATE TABLE brokers (
  slug TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('registry', 'custom')),
  data TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  verify_status TEXT NOT NULL,
  removed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles (id),
  broker_slug TEXT NOT NULL REFERENCES brokers (slug),
  kind TEXT NOT NULL,
  legal_basis TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'draft', 'sent', 'acknowledged', 'action_required',
    'completed', 'refused', 'closed', 'escalated'
  )),
  ref_token TEXT NOT NULL UNIQUE,
  template_id TEXT NOT NULL,
  template_version INTEGER NOT NULL,
  sealed TEXT NOT NULL,
  sent_at TEXT,
  due_at TEXT,
  escalate_after TEXT,
  parent_request_id TEXT REFERENCES requests (id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX requests_profile_id ON requests (profile_id);
CREATE INDEX requests_broker_slug ON requests (broker_slug);

CREATE TABLE request_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  sealed TEXT,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX request_events_request_id ON request_events (request_id);

CREATE TRIGGER request_events_append_only
BEFORE UPDATE ON request_events
BEGIN
  SELECT RAISE(ABORT, 'request_events is append-only');
END;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  sealed TEXT,
  updated_at TEXT NOT NULL
) STRICT;
`
