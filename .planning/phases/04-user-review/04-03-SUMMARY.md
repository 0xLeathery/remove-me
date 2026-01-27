---
phase: 04-user-review
plan: 03
subsystem: api
tags: [nextjs, api-routes, zod, supabase, typescript]

# Dependency graph
requires:
  - phase: 04-01
    provides: status column and removal_status enum
provides:
  - POST /api/approaches/approve for batch approval
  - POST /api/approaches/reject for individual rejection
  - POST /api/approaches/skip for individual skipping
  - Query functions for status operations
affects: [04-02, 05-submission]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Batch operation with per-item error tracking
    - Zod schema validation for API routes
    - Single-item status update operations

key-files:
  created:
    - src/app/api/approaches/approve/route.ts
    - src/app/api/approaches/reject/route.ts
    - src/app/api/approaches/skip/route.ts
  modified:
    - src/lib/approaches/queries.ts

key-decisions:
  - "Batch approve supports 1-100 IDs for Approve All functionality"
  - "Individual updates in batch for per-item error tracking"
  - "Status timestamp fields (approved_at, rejected_at, skipped_at) tracked separately"

patterns-established:
  - "Status API pattern: validate with Zod, authenticate, update status field"
  - "Batch operation pattern: loop with per-item error collection"

# Metrics
duration: 3min
completed: 2026-01-28
---

# Phase 4 Plan 3: Approval/Reject/Skip API Routes Summary

**Three API routes for managing removal approach review status with batch support**

## Performance

- **Duration:** 3 min
- **Started:** 2026-01-27T23:38:18Z
- **Completed:** 2026-01-27T23:41:19Z
- **Tasks:** 3
- **Files created:** 3
- **Files modified:** 1

## Accomplishments
- Added ApproachWithBroker interface for review queue display
- Added listApproachesWithBrokers query with status filtering
- Created approveApproaches batch operation with error tracking
- Created rejectApproach and skipApproach operations
- Updated listPendingApproaches to use status field
- Created POST /api/approaches/approve endpoint (1-100 IDs)
- Created POST /api/approaches/reject endpoint (single ID)
- Created POST /api/approaches/skip endpoint (single ID)

## Task Commits

Each task was committed atomically:

1. **Task 1: Update approach queries with status operations** - `f997320` (feat)
2. **Task 2: Create approve API route** - `3f03a6a` (feat)
3. **Task 3: Create reject and skip API routes** - `b5cf194` (feat)

**Plan metadata:** [pending] (docs: complete plan)

## Files Created/Modified
- `src/lib/approaches/queries.ts` - Added status operations (approveApproaches, rejectApproach, skipApproach, listApproachesWithBrokers)
- `src/app/api/approaches/approve/route.ts` - Batch approve endpoint
- `src/app/api/approaches/reject/route.ts` - Reject endpoint
- `src/app/api/approaches/skip/route.ts` - Skip endpoint

## API Reference

### POST /api/approaches/approve
Batch approve one or more approaches.

**Request:**
```json
{ "approachIds": ["uuid1", "uuid2", ...] }
```

**Response:**
```json
{ "success": true, "approved": 2, "errors": [] }
```

### POST /api/approaches/reject
Reject a single approach.

**Request:**
```json
{ "approachId": "uuid" }
```

**Response:**
```json
{ "success": true }
```

### POST /api/approaches/skip
Skip a single approach.

**Request:**
```json
{ "approachId": "uuid" }
```

**Response:**
```json
{ "success": true }
```

## Decisions Made
- **Batch approve limit:** 1-100 IDs per request to support "Approve All" while preventing abuse.
- **Individual updates:** Loop through IDs individually to track per-item errors rather than failing entire batch.
- **Timestamp tracking:** Each status change records its timestamp (approved_at, rejected_at, skipped_at).

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## Next Phase Readiness
- API routes ready for UI integration (04-02)
- Status operations support review queue workflow
- Batch approve enables efficient bulk actions

---
*Phase: 04-user-review*
*Completed: 2026-01-28*
