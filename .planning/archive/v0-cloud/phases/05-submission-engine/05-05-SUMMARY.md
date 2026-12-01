---
phase: 05-submission-engine
plan: 05
subsystem: submission
tags: [inngest, captcha, 2captcha, playwright, resend, email]

# Dependency graph
requires:
  - phase: 05-02
    provides: Inngest client and API route setup
  - phase: 05-03
    provides: Form filler module with CAPTCHA detection
  - phase: 05-04
    provides: Email sender module with Resend
provides:
  - CAPTCHA solver with 2captcha integration (reCAPTCHA, Turnstile, hCaptcha, image)
  - Inngest submitWebForm function for web form submissions
  - Inngest submitEmail function for email-based removal requests
  - Durable execution with 3 retries and concurrency controls
affects: [05-06-batch-orchestrator, submission-monitoring, user-dashboard]

# Tech tracking
tech-stack:
  added: ["@2captcha/captcha-solver"]
  patterns: ["Inngest step functions for durable workflows", "CAPTCHA injection via page.evaluate"]

key-files:
  created:
    - src/lib/submission/captcha-solver.ts
    - src/inngest/functions/submit-web-form.ts
    - src/inngest/functions/submit-email.ts
  modified:
    - src/app/api/inngest/route.ts

key-decisions:
  - "Lazy solver instantiation for serverless compatibility"
  - "4 concurrent submissions per user, 10s per-broker throttle"
  - "CAPTCHA solving as separate Inngest step for failure isolation"

patterns-established:
  - "Inngest step.run for each atomic operation (load-data, update-status, submit)"
  - "Method-based filtering in function handler (skip if wrong method)"
  - "Profile value extraction with nested field and array notation support"

# Metrics
duration: 4min
completed: 2026-01-28
---

# Phase 5 Plan 05: CAPTCHA Solver & Inngest Functions Summary

**2captcha CAPTCHA solver with durable Inngest functions for web form and email submission workflows**

## Performance

- **Duration:** 4 min
- **Started:** 2026-01-28T00:48:06Z
- **Completed:** 2026-01-28T00:51:44Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- CAPTCHA solver supporting reCAPTCHA v2/v3, Cloudflare Turnstile, hCaptcha, and image CAPTCHAs
- submitWebForm Inngest function with CAPTCHA detection and solving workflow
- submitEmail Inngest function for email-based removal via Resend
- Concurrency and rate limiting configured per project decisions

## Task Commits

Each task was committed atomically:

1. **Task 1: Install 2captcha and create CAPTCHA solver** - `cb9220e` (feat)
2. **Task 2: Create Inngest submission functions** - `8ed557f` (feat)

## Files Created/Modified
- `src/lib/submission/captcha-solver.ts` - 2captcha integration with solve and inject functions
- `src/inngest/functions/submit-web-form.ts` - Durable web form submission with CAPTCHA handling
- `src/inngest/functions/submit-email.ts` - Email removal request via Resend
- `src/app/api/inngest/route.ts` - Updated to register both functions

## Decisions Made
- Lazy solver instantiation: Solver created on first use rather than at module load to avoid errors when CAPTCHA_API_KEY is not set (common in development)
- Method filtering in handlers: Both functions listen to same event but filter by method field, allowing future method handlers to be added without changing event schema
- Profile value extraction: Helper function supports nested fields (e.g., "addresses[0].city") for flexible field mapping from approach configurations

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None - all TypeScript compiled successfully and linting passed.

## User Setup Required

User must configure 2captcha API key for CAPTCHA solving:

1. Sign up at https://2captcha.com and add balance ($3 minimum recommended)
2. Copy API key from Dashboard
3. Add to `.env.local`:
   ```
   CAPTCHA_API_KEY=your-2captcha-api-key
   ```

**Note:** CAPTCHA solving is optional - form submissions will fail gracefully if CAPTCHA is detected but no API key is configured.

## Next Phase Readiness
- Core submission functions complete and registered
- Ready for batch orchestrator (05-06) to trigger individual submissions
- Status tracking via queries module enables UI feedback

---
*Phase: 05-submission-engine*
*Completed: 2026-01-28*
