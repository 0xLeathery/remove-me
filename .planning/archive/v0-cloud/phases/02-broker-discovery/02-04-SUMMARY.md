---
phase: 02-broker-discovery
plan: 04
subsystem: api
tags: [discovery, serper, web-search, encryption, profile]

# Dependency graph
requires:
  - phase: 02-broker-discovery
    provides: discoverBrokers() function and DiscoveredBroker type
  - phase: 01-foundation-security
    provides: profile encryption/decryption, Supabase server client
provides:
  - POST /api/brokers/discover endpoint
  - DiscoverButton UI component
  - User-initiated broker discovery flow
affects: [opt-out-tracking, submission-engine]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Server-side profile decryption in API routes
    - Client component with fetch to internal API

key-files:
  created:
    - src/app/api/brokers/discover/route.ts
    - src/components/brokers/DiscoverButton.tsx
  modified:
    - src/app/(protected)/brokers/page.tsx

key-decisions:
  - "API route decrypts profile server-side using same crypto modules as client"
  - "Optional address used for city/state discovery context"
  - "Graceful handling when SERPER_API_KEY not set (returns empty array)"

patterns-established:
  - "Server-side profile decryption pattern for API routes"
  - "Discovery results displayed in expandable card section"

# Metrics
duration: 6min
completed: 2026-01-27
---

# Phase 02 Plan 04: Broker Discovery Wiring Summary

**API route and UI button to discover new brokers using user profile data via Serper web search**

## Performance

- **Duration:** 6 min
- **Started:** 2026-01-27T14:26:00Z
- **Completed:** 2026-01-27T14:32:00Z
- **Tasks:** 3
- **Files modified:** 3

## Accomplishments
- POST /api/brokers/discover endpoint loads and decrypts user profile
- DiscoverButton component with loading, results, error, and empty states
- Brokers page updated with responsive discovery button placement
- Graceful degradation when SERPER_API_KEY not configured

## Task Commits

Each task was committed atomically:

1. **Task 1: Create broker discovery API route** - `be93745` (feat)
2. **Task 2: Create discovery UI component** - `9f169b0` (feat)
3. **Task 3: Add discovery button to brokers page** - `d703498` (feat)

## Files Created/Modified
- `src/app/api/brokers/discover/route.ts` - POST endpoint that decrypts profile, calls discoverBrokers()
- `src/components/brokers/DiscoverButton.tsx` - Client component with button, loading, results display
- `src/app/(protected)/brokers/page.tsx` - Added DiscoverButton to header section

## Decisions Made
- Reused crypto modules (decrypt, deriveKey) from load-profile.ts for server context
- First address only used for city/state (optional enhancement)
- Excluded existing broker domains from discovery results
- Empty array returned gracefully when API key missing (no crash)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None

## User Setup Required

**SERPER_API_KEY required for discovery to function.** Add to `.env.local`:
```
SERPER_API_KEY=your_serper_api_key_here
```
Get API key from https://serper.dev/

Without this key, discovery returns empty results (graceful degradation).

## Next Phase Readiness
- Broker discovery fully wired end-to-end
- Users can click "Discover New Brokers" to find brokers with their data
- Ready for Phase 03 (Opt-out Tracking) - discovered brokers can be tracked

---
*Phase: 02-broker-discovery*
*Completed: 2026-01-27*
