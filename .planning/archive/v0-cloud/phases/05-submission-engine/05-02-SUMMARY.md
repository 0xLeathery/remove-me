---
phase: 05-submission-engine
plan: 02
subsystem: infra
tags: [inngest, background-jobs, durable-execution, webhooks]

# Dependency graph
requires:
  - phase: 05-01
    provides: submissions database schema
provides:
  - Inngest client with typed events
  - API route for Inngest webhooks
  - Background job infrastructure ready
affects: [05-03-web-form, 05-04-email, 05-05-batch]

# Tech tracking
tech-stack:
  added: [inngest@3.49.3]
  patterns: [inngest-serve-pattern, typed-events]

key-files:
  created:
    - src/inngest/client.ts
    - src/app/api/inngest/route.ts
  modified:
    - package.json
    - package-lock.json

key-decisions:
  - "App ID 'remove-me-app' for Inngest client identification"
  - "Event types defined upfront for type-safe sending"
  - "Empty functions array - functions added incrementally"

patterns-established:
  - "Inngest serve pattern: serve({ client, functions }) in API route"
  - "Event naming: 'submission/{action}.{qualifier}' convention"

# Metrics
duration: 2min
completed: 2026-01-28
---

# Phase 05 Plan 02: Inngest Setup Summary

**Inngest background job infrastructure with typed events for durable submission processing**

## Performance

- **Duration:** 2 min
- **Started:** 2026-01-28T00:36:07Z
- **Completed:** 2026-01-28T00:38:16Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Installed Inngest for durable job execution
- Created typed event system for submission workflows
- Set up API route for Inngest Dev Server discovery

## Task Commits

Each task was committed atomically:

1. **Task 1: Install Inngest and create client** - `bd14176` (feat)
2. **Task 2: Create Inngest API route** - `a7647ef` (feat)

## Files Created/Modified
- `src/inngest/client.ts` - Inngest client instance and SubmissionEvents type definitions
- `src/app/api/inngest/route.ts` - Webhook endpoint serving GET/POST/PUT handlers
- `package.json` - Added inngest dependency
- `package-lock.json` - Lock file updated

## Decisions Made
None - followed plan as specified

## Deviations from Plan
None - plan executed exactly as written

## Issues Encountered
None

## User Setup Required

**External services require manual configuration.** For local development:

- **INNGEST_EVENT_KEY** - Optional for local dev (use 'test' or omit)
- **INNGEST_SIGNING_KEY** - Only needed for production deployment

To test locally:
1. Run `npm run dev` to start Next.js
2. Run `npx inngest-cli@latest dev` to start Inngest Dev Server
3. Dev server discovers endpoint at http://localhost:3000/api/inngest

## Next Phase Readiness
- Inngest infrastructure ready for function implementation
- Next plans (05-03, 05-04, 05-05) will add submission functions
- Functions are added to the functions array in route.ts as implemented

---
*Phase: 05-submission-engine*
*Completed: 2026-01-28*
