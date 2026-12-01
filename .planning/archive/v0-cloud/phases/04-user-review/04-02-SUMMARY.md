---
phase: 04-user-review
plan: 02
subsystem: settings
tags: [api, supabase, zod, settings]

dependency-graph:
  requires: [04-01]
  provides: [settings-queries, settings-api]
  affects: [04-03]

tech-stack:
  added: []
  patterns: [upsert-with-race-handling]

key-files:
  created:
    - src/lib/settings/queries.ts
    - src/app/api/settings/route.ts
  modified: []

decisions:
  - "Upsert pattern for settings with 23505 race condition handling"
  - "Auto-approve threshold constrained to 0.5-1.0 via Zod"
  - "Ensure settings exist before update via getOrCreateSettings call"

metrics:
  duration: "2 min"
  completed: "2026-01-28"
---

# Phase 04 Plan 02: Settings API Summary

Settings API with upsert-based getOrCreateSettings and Zod-validated PATCH endpoint.

## What Was Built

### Settings Query Module (`src/lib/settings/queries.ts`)

Created a query module for user settings CRUD operations:

```typescript
export async function getOrCreateSettings(userId: string): Promise<UserSettings>
export async function updateSettings(userId: string, updates: {...}): Promise<UserSettings>
```

- **getOrCreateSettings**: Attempts to fetch existing settings, creates with defaults if not found
- **Race condition handling**: Catches PostgreSQL 23505 (unique violation) and retries fetch
- **updateSettings**: Converts camelCase input to snake_case for database, partial updates supported

### Settings API Route (`src/app/api/settings/route.ts`)

Two HTTP handlers:

| Method | Purpose | Auth | Validation |
|--------|---------|------|------------|
| GET | Retrieve settings (auto-create if needed) | Required | - |
| PATCH | Update settings | Required | Zod schema |

**Zod validation for PATCH:**
```typescript
const UpdateSettingsSchema = z.object({
  requireReview: z.boolean().optional(),
  autoApproveThreshold: z.number().min(0.5).max(1.0).optional(),
});
```

## Key Implementation Details

### Upsert Pattern for Settings

The `getOrCreateSettings` function uses a select-then-insert pattern rather than a database upsert:

1. Try to select existing settings
2. If found, return immediately
3. If not found, insert with defaults
4. If insert fails with 23505 (race condition), re-select and return

This handles concurrent requests that might both try to create settings for a new user.

### Threshold Constraints

Auto-approve threshold is validated to be between 0.5 and 1.0:
- 0.5 is minimum reasonable confidence (50%)
- 1.0 means require 100% confidence for auto-approval

## Commits

| Hash | Type | Description |
|------|------|-------------|
| 919ef45 | feat | Create settings query module |
| d20b981 | feat | Create settings API route |

## Deviations from Plan

None - plan executed exactly as written.

## Verification Results

- [x] `getOrCreateSettings` and `updateSettings` exported from queries module
- [x] `GET` and `PATCH` handlers exported from API route
- [x] `npm run build` passes without errors

## Next Phase Readiness

**Phase 04-03** (Review UI Components) can proceed:
- Settings API available at `/api/settings`
- Settings support get-or-create pattern for UI initialization
- Partial updates supported for individual preference changes
