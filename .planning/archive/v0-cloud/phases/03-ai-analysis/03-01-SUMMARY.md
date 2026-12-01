---
phase: 03-ai-analysis
plan: 01
status: complete
started: 2026-01-27T05:56:53Z
completed: 2026-01-27T05:58:58Z
duration: 2 min
subsystem: ai-infrastructure
tags: [database, migrations, typescript, ai-settings, removal-approaches]

dependency_graph:
  requires:
    - 02-broker-discovery (brokers table for foreign key)
    - 01-foundation-security (update_updated_at trigger function)
  provides:
    - ai_settings table with encrypted API key storage
    - removal_approaches and approach_versions tables
    - TypeScript types for AI provider configuration
    - Row-to-object converter functions
  affects:
    - 03-02 (AI provider integration will query ai_settings)
    - 03-03 (Form analysis will create removal_approaches)
    - Future phases using approach templates

tech_stack:
  added: []
  patterns:
    - "JSONB for flexible field_mappings and submit_action storage"
    - "Version archiving via BEFORE UPDATE trigger"
    - "Separate database row types (snake_case) and app types (camelCase)"
    - "Converter functions hide encrypted data from client (hasApiKey boolean)"

key_files:
  created:
    - supabase/migrations/005_ai_settings.sql
    - supabase/migrations/006_removal_approaches.sql
    - src/types/ai.ts
    - src/lib/ai/types.ts
  modified: []

decisions:
  - id: "03-01-001"
    decision: "One ai_settings row per user (UNIQUE constraint)"
    rationale: "Simplifies queries and avoids provider selection complexity"

  - id: "03-01-002"
    decision: "One active removal_approach per broker (UNIQUE constraint)"
    rationale: "Avoids duplicate approaches; version history preserves changes"

  - id: "03-01-003"
    decision: "Shared RLS for removal_approaches (all authenticated can read)"
    rationale: "Community templates benefit all users; creator-only update"

  - id: "03-01-004"
    decision: "Archive to approach_versions on field/action/confidence changes"
    rationale: "Preserves history for rollback; ignores non-substantive updates"

metrics:
  tasks: 3
  commits: 3
  files_created: 4
  files_modified: 0
  lines_added: ~307
---

# Phase 03 Plan 01: AI Settings and Removal Approaches Schema Summary

**One-liner:** Database schema for AI provider settings with encrypted API keys and broker-specific removal approaches with version history.

## What Was Built

### Database Tables

**ai_settings** - User AI provider configuration:
- Supports anthropic, openai, google, ollama providers
- Encrypted API key storage (encrypted_api_key + api_key_iv)
- Ollama base URL for local model support
- Optional model override for custom model names
- One row per user (UNIQUE on user_id)

**removal_approaches** - Broker-specific removal strategies:
- Links to brokers table (one approach per broker)
- JSONB field_mappings for form field mapping
- JSONB submit_action for submission strategy
- Confidence score (0-1) for approach reliability
- Approval workflow (is_approved, approved_by, approved_at)
- Form hash for change detection

**approach_versions** - Version history:
- Archives old approaches on substantive updates
- Auto-incrementing version_number
- Preserves field_mappings, submit_action, confidence, notes, form_hash

### TypeScript Types

**Database Row Types (src/types/ai.ts):**
- `AiSettingsRow` - snake_case matching database columns
- `RemovalApproachRow` - snake_case with JSONB as unknown
- `ApproachVersionRow` - version history row type
- `AiProviderType` and `RemovalMethodType` enums

**Application Types (src/lib/ai/types.ts):**
- `AiProvider`, `RemovalMethod`, `ProfileField` - type aliases
- `FieldMapping` - form field mapping structure
- `SubmitAction` - submission action structure
- `RemovalApproach` - camelCase app-level type
- `AiSettings` - camelCase with hasApiKey (hides encrypted data)
- `approachRowToApproach()` - converter function
- `settingsRowToSettings()` - converter function

## RLS Policies

**ai_settings:**
- SELECT: user_id = auth.uid()
- INSERT: user_id = auth.uid()
- UPDATE: user_id = auth.uid()
- No DELETE (settings persist)

**removal_approaches:**
- SELECT: all authenticated (shared data)
- INSERT: created_by = auth.uid()
- UPDATE: created_by = auth.uid() (creator only)
- No DELETE (soft delete via is_approved = false)

**approach_versions:**
- SELECT: all authenticated (read history)
- No INSERT/UPDATE/DELETE (trigger-managed)

## Key Implementation Details

1. **Encrypted API Keys:** Same pattern as profile encryption - encrypted_api_key + api_key_iv stored separately

2. **Version Archiving:** BEFORE UPDATE trigger archives old version only when field_mappings, submit_action, or confidence changes (ignores notes-only updates)

3. **Form Hash:** SHA-256 hash stored for change detection - enables detecting when broker forms change

4. **Type Safety:** Strict separation between database types (unknown for JSONB) and application types (typed interfaces)

## Deviations from Plan

None - plan executed exactly as written.

## Commits

| Commit | Type | Description |
|--------|------|-------------|
| 26b2a93 | feat | Create ai_settings database migration |
| c700f84 | feat | Create removal approaches database migration |
| 86ef1b3 | feat | Create TypeScript types for AI tables |

## Next Phase Readiness

**Ready for 03-02 (AI Provider Integration):**
- ai_settings table ready for storing encrypted API keys
- TypeScript types available for type-safe queries
- Converter functions ready for query results

**Pending User Actions:**
- Apply migrations to Supabase project:
  - `supabase/migrations/005_ai_settings.sql`
  - `supabase/migrations/006_removal_approaches.sql`
