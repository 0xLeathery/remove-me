---
phase: 05
plan: 01
name: "Database Schema"
status: complete
duration: "4 min"
completed: "2026-01-28"

subsystem: "submission-engine"
tags: ["database", "migration", "types", "rls"]

dependency_graph:
  requires: ["04-user-review"]
  provides: ["submissions-table", "submission-types"]
  affects: ["05-02", "05-03", "05-04", "05-05", "05-06"]

tech_stack:
  added: []
  patterns: ["submission-status-enum", "user-scoped-rls"]

key_files:
  created:
    - supabase/migrations/009_submissions.sql
    - src/types/submission.ts
    - src/lib/submission/types.ts
  modified: []

decisions:
  - id: "submission-status-enum"
    choice: "PostgreSQL enum for status"
    rationale: "Type safety at database level, matches TypeScript union type"
  - id: "unique-approach-user"
    choice: "UNIQUE(approach_id, user_id) constraint"
    rationale: "One active submission per approach per user prevents duplicates"
  - id: "no-delete-policy"
    choice: "No DELETE RLS policy"
    rationale: "Submissions preserved for audit trail"

metrics:
  tasks_completed: 2
  tasks_total: 2
  commits: 2
---

# Phase 5 Plan 1: Database Schema Summary

**One-liner:** PostgreSQL submissions table with status enum and user-scoped RLS.

## What Was Built

### Migration (009_submissions.sql)

Created submissions table for tracking opt-out form submission state:

**Status Enum:**
```sql
CREATE TYPE submission_status AS ENUM (
  'pending',     -- Queued but not started
  'submitting',  -- Currently being processed
  'success',     -- Successfully submitted
  'failed',      -- Failed after all retries
  'cancelled'    -- User cancelled
);
```

**Table Columns:**
- `id` - UUID primary key
- `approach_id` - FK to removal_approaches
- `user_id` - FK to auth.users
- `status` - submission_status enum
- `attempt_count` / `max_attempts` - Retry tracking
- `last_error` - Error message from failed attempts
- `submitted_at` - Timestamp of successful submission
- `next_retry_at` - Scheduled retry timestamp
- `created_at` / `updated_at` - Audit timestamps

**Constraints:**
- UNIQUE(approach_id, user_id) - One submission per approach per user

**Indexes:**
- idx_submissions_user_id
- idx_submissions_status
- idx_submissions_approach_id

**RLS Policies:**
- SELECT: Users can view own submissions
- INSERT: Users can insert own submissions
- UPDATE: Users can update own submissions (for cancellation)
- No DELETE policy (audit preservation)

### TypeScript Types

**src/types/submission.ts** (database row types):
- `SubmissionStatus` - Union type matching DB enum
- `SubmissionRow` - Exact match to database schema (snake_case)

**src/lib/submission/types.ts** (application types):
- `Submission` - Rich type with joined broker data (camelCase)
- `SubmissionProgress` - Real-time update payload
- `BatchSubmissionRequest` - Batch operation input
- `SubmissionResult` - Operation result tracking

## Commits

1. `d91f4fd` - feat(05-01): create submissions database migration
2. `fac0099` - feat(05-01): create TypeScript types for submissions

## Deviations from Plan

None - plan executed exactly as written.

## Verification Results

- [x] Migration file exists at supabase/migrations/009_submissions.sql
- [x] SQL creates submissions table with all required columns
- [x] RLS policies restrict access to user's own submissions
- [x] TypeScript types compile without errors
- [x] SubmissionStatus enum matches database enum values

## Next Phase Readiness

**Ready for Plan 05-02 (Submission Queue):**
- Database schema provides foundation for queue operations
- Types ready for service layer implementation
- Status transitions defined for state machine

**User Action Required:**
- Apply migration: `supabase/migrations/009_submissions.sql`
