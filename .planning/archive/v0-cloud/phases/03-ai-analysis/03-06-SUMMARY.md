---
phase: 03-ai-analysis
plan: 06
subsystem: ai-analysis
tags: [api, storage, supabase, approaches]

dependency-graph:
  requires: [03-01, 03-02, 03-05]
  provides: [analysis-api, approach-storage, approach-queries]
  affects: [04-removal-workflow, 05-submission]

tech-stack:
  added: []
  patterns: [api-route, crud-storage, version-history]

key-files:
  created:
    - src/lib/approaches/storage.ts
    - src/lib/approaches/queries.ts
    - src/app/api/analyze/route.ts
  modified: []

decisions:
  - id: approach-versioning
    choice: Archive current version before update
    rationale: Maintains full history for auditing and rollback
  - id: approval-reset
    choice: Reset is_approved to false on approach update
    rationale: Re-analysis may produce different results requiring re-verification
  - id: cached-approach
    choice: Return cached approved approach unless forceReanalyze
    rationale: Avoids redundant LLM calls for known-good approaches

metrics:
  duration: 8 min
  completed: 2026-01-27
---

# Phase 03 Plan 06: Analysis API and Approach Storage Summary

**One-liner:** POST /api/analyze endpoint with approach CRUD and version tracking via Supabase

## What Was Built

### 1. Approach Storage Module (src/lib/approaches/storage.ts)

CRUD operations for removal approaches:
- `saveApproach()`: Save new approach for broker (unique constraint on broker_id)
- `updateApproach()`: Update with version archival (archives to approach_versions table)
- `getApproachByBrokerId()`: Retrieve approach for specific broker
- `getApproachVersions()`: Get full version history

Key behaviors:
- Reset `is_approved` to false on update (requires re-approval)
- Archive current version before overwriting
- Proper error handling for constraint violations

### 2. Approach Query Helpers (src/lib/approaches/queries.ts)

Query helpers returning application-level types:
- `findApproachByBrokerId()`: Get approach with camelCase types
- `listPendingApproaches()`: All unapproved approaches
- `listApprovedApproaches()`: Community templates
- `hasApproach()`: Check existence
- `listUserApproaches()`: Approaches created by user

### 3. Analysis API Route (src/app/api/analyze/route.ts)

POST /api/analyze endpoint:
- Requires authentication
- Validates broker exists and has opt_out_url
- Returns cached approved approach if available (unless forceReanalyze)
- Uses app-level AI provider (getConfiguredProvider from env vars)
- Runs analyzeBrokerPage for LLM analysis
- Optionally saves result as new approach or updates existing

Request schema:
```typescript
{
  brokerId: string;      // Required - broker UUID
  url?: string;          // Optional - override broker's opt_out_url
  saveApproach?: boolean; // Default false - persist result
  forceReanalyze?: boolean; // Default false - bypass cache
}
```

## Architecture Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Version archival | Archive before update | Full history for audit/rollback |
| Approval reset | Reset on update | Changed analysis needs re-verification |
| Cache behavior | Return approved if exists | Avoid redundant LLM calls |
| App-level AI keys | Environment variables | Simplified deployment, no per-user setup |

## Commits

| Hash | Type | Description |
|------|------|-------------|
| 1067d92 | feat | Create approach storage module |
| 6146c0e | feat | Create approach query helpers |
| 8b93ff1 | feat | Create analysis API route |

## Verification Results

- All TypeScript files compile without errors
- API route properly validates requests with Zod
- Storage module handles constraint violations gracefully
- Human verification: End-to-end pipeline tested and approved

## Deviations from Plan

None - plan executed exactly as written.

## Phase Completion Status

This plan completes Phase 3 (AI Analysis). All 6 plans delivered:

| Plan | Name | Status |
|------|------|--------|
| 03-01 | AI Schema & Types | Complete |
| 03-02 | Page Scraping | Complete |
| 03-03 | AI Provider Integration | Complete |
| 03-04 | AI Provider Settings UI | Skipped (app-level keys) |
| 03-05 | AI Analysis Core | Complete |
| 03-06 | Analysis API Route | Complete |

## Next Phase Readiness

**Phase 4: Removal Workflow** can now proceed:
- Analysis API provides on-demand broker page analysis
- Approach storage enables saving and retrieving removal approaches
- Approved approaches serve as community templates

Dependencies provided:
- `POST /api/analyze` - Trigger broker analysis
- `saveApproach()`, `getApproachByBrokerId()` - Approach persistence
- `findApproachByBrokerId()`, `listPendingApproaches()` - Query helpers
