---
phase: 02-broker-discovery
plan: 01
subsystem: database
tags: [postgres, supabase, zod, typescript, full-text-search, fuzzy-matching, pg_trgm]

# Dependency graph
requires:
  - phase: 01-foundation-security
    provides: Database patterns (RLS, triggers, migrations)
provides:
  - Broker database table with enums and indexes
  - Full-text search on broker name/domain
  - Fuzzy matching via pg_trgm extension
  - TypeScript types for broker data
  - Zod validation schemas for broker operations
affects: [02-02, broker-search, broker-seeding, removal-queue]

# Tech tracking
tech-stack:
  added: [pg_trgm]
  patterns: [fuzzy-search-rpc, shared-data-rls]

key-files:
  created:
    - supabase/migrations/003_brokers.sql
    - src/lib/brokers/types.ts
    - src/lib/validation/broker-schemas.ts
  modified: []

key-decisions:
  - "Shared RLS: Brokers readable by all authenticated users (not user-specific)"
  - "Fuzzy search via pg_trgm with configurable similarity threshold"
  - "Domain as unique constraint to prevent duplicate broker entries"

patterns-established:
  - "Shared data RLS: SELECT policy with USING (TRUE) for authenticated role"
  - "Snake/camel conversion utilities for database row mapping"
  - "Generated tsvector column for full-text search with weighted fields"

# Metrics
duration: 2min
completed: 2026-01-27
---

# Phase 02 Plan 01: Broker Database Schema Summary

**Broker table with opt-out method enums, full-text search tsvector, and pg_trgm fuzzy matching for typo-tolerant search**

## Performance

- **Duration:** 2 min
- **Started:** 2026-01-27T03:35:50Z
- **Completed:** 2026-01-27T03:37:40Z
- **Tasks:** 2
- **Files created:** 3

## Accomplishments
- Database migration with brokers table, opt_out_method/broker_category enums, and complete indexing
- Full-text search via generated tsvector column with weighted fields (name A, domain B, notes C)
- Fuzzy search RPC function using pg_trgm extension with configurable similarity threshold
- TypeScript types with camelCase/snake_case conversion utilities
- Zod schemas for broker validation, seeding, and search parameters

## Task Commits

Each task was committed atomically:

1. **Task 1: Create broker database migration** - `0c61063` (feat)
2. **Task 2: Create TypeScript types and Zod schemas** - `9aeffe6` (feat)

## Files Created/Modified
- `supabase/migrations/003_brokers.sql` - Broker table, enums, indexes, RLS, fuzzy search function
- `src/lib/brokers/types.ts` - Broker, BrokerRow, DiscoveredBroker types, conversion utilities
- `src/lib/validation/broker-schemas.ts` - Zod schemas for broker data validation

## Decisions Made
- **Shared RLS pattern:** Brokers are shared data, so RLS allows all authenticated users to read. No INSERT/UPDATE/DELETE policies - admin only via service role.
- **Domain uniqueness:** Domain field has UNIQUE constraint to prevent duplicate broker entries.
- **Fuzzy search function:** Created `search_brokers_fuzzy` RPC that combines trigram similarity with ILIKE fallback, configurable threshold (default 0.3).
- **Generated tsvector:** Full-text search column auto-updates via GENERATED ALWAYS AS, avoiding manual trigger maintenance.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None

## User Setup Required

User must apply database migration to Supabase project:
- `supabase/migrations/003_brokers.sql`

## Next Phase Readiness
- Broker schema ready for seeding with initial broker data (02-02)
- Types and schemas ready for broker search service implementation
- No blockers for next plan

---
*Phase: 02-broker-discovery*
*Completed: 2026-01-27*
