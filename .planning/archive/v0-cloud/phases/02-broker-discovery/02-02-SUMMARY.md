---
phase: 02-broker-discovery
plan: 02
status: complete
started: 2026-01-27T13:40:00Z
completed: 2026-01-27T13:50:00Z
subsystem: broker-discovery
tags: [brokers, seed-data, serper, react-query, ui]

dependency-graph:
  requires:
    - 02-01 (broker types and schemas)
  provides:
    - 59-broker seed data with opt-out metadata
    - Supabase query layer for broker search
    - Serper-based broker discovery
    - Broker list UI with search/filter
  affects:
    - 03-opt-out-tracking (will use broker data)
    - 04-progress-dashboard (will show broker stats)

tech-stack:
  added:
    - "@tanstack/react-query@5.x"
  patterns:
    - React Query with queryKey for caching
    - Debounced search input (300ms)
    - Paginated data fetching
    - Badge variants for category/method/difficulty

key-files:
  created:
    - src/lib/brokers/seed-data.ts
    - src/lib/brokers/queries.ts
    - src/lib/brokers/search.ts
    - src/components/brokers/BrokerCard.tsx
    - src/components/brokers/BrokerList.tsx
    - src/components/brokers/BrokerSearch.tsx
    - src/app/(protected)/brokers/page.tsx
    - src/app/providers.tsx
    - src/components/ui/badge.tsx
    - src/components/ui/skeleton.tsx
  modified:
    - src/app/layout.tsx
    - package.json

decisions:
  - name: React Query for data fetching
    date: 2026-01-27
    rationale: Provides caching, stale-while-revalidate, and query invalidation out of the box
    alternatives: SWR, manual fetch with useState
  - name: 59 brokers in seed data
    date: 2026-01-27
    rationale: Comprehensive coverage of major people search and marketing data brokers
    alternatives: Start with smaller set
  - name: Server-side discovery function
    date: 2026-01-27
    rationale: API key security - Serper key should not be exposed to client
    alternatives: Edge function, client with proxy

metrics:
  duration: ~10 min
  tasks: 3/3
  commits: 3
---

# Phase 02 Plan 02: Broker Seed Data, Queries, and UI Summary

**One-liner:** 59 data brokers with opt-out metadata, Supabase queries with full-text search, Serper discovery function, and searchable broker list page.

## What Was Built

### Task 1: Broker Seed Data and Query Layer (1363983)

Created comprehensive seed data with 59 real data brokers including:
- **People Search Sites (45+):** Spokeo, WhitePages, BeenVerified, Intelius, TruePeopleSearch, FastPeopleSearch, Radaris, MyLife, and many more
- **Marketing Brokers (8):** Acxiom, Epsilon, Oracle Data Cloud, Experian, Equifax, TransUnion, LexisNexis, CoreLogic

Each broker includes:
- Accurate opt-out URLs (researched from Privacy Rights Clearinghouse)
- Opt-out method (web_form, email, phone, mail, api, login_required)
- Required information for opt-out (name, email, address, phone, dob, ssn_last4, photo_id, profile_url)
- Verification type (email, phone, captcha, document)
- Difficulty rating (easy, medium, hard)
- Estimated processing days
- California registration status
- Notes for special cases

Query layer provides:
- `searchBrokers()` - Full-text search with category/method filters and pagination
- `fuzzySearchBrokers()` - Typo-tolerant name search using pg_trgm
- `getBrokerById()` - Single broker lookup
- `getBrokerByDomain()` - Domain lookup for discovered brokers
- `getAllBrokers()` - All active brokers (no filters)
- `getBrokerCount()` - Total count for UI

### Task 2: Broker Discovery via Web Search (dc53a43)

Created Serper-based discovery function:
- `discoverBrokers()` - Searches for user's name and finds people search results
- `isPeopleSearchResult()` - Filters results using keyword matching
- `deduplicateByDomain()` - Removes duplicate broker entries
- `isKnownPeopleSearchDomain()` - Quick check for known broker domains
- `KNOWN_PEOPLE_SEARCH_DOMAINS` - List of common people search sites

Features:
- Constructs two search queries per user (exposure search, broker search)
- Extracts domains from search results
- Filters out known brokers to find new ones
- Handles missing API key gracefully (returns empty array)
- Server-side only (uses process.env.SERPER_API_KEY)

### Task 3: Broker List UI (32099f3)

Created searchable, filterable broker list:
- **BrokerCard:** Displays broker with category badge, method badge, difficulty indicator, estimated days, required info badges, and notes
- **BrokerSearch:** Debounced text input (300ms), category dropdown, opt-out method dropdown
- **BrokerList:** React Query data fetching, pagination (12 per page), loading/empty states
- **Brokers Page:** Protected route at /brokers with auth check

UI additions:
- Badge component with variants (success, warning, destructive, info, purple, orange)
- Skeleton component for loading states
- Providers wrapper with QueryClientProvider

## Verification Results

| Check | Result |
|-------|--------|
| Seed data broker count | 59 (>50 required) |
| searchBrokers export | Yes |
| fuzzySearchBrokers export | Yes |
| getBrokerById export | Yes |
| getBrokerByDomain export | Yes |
| discoverBrokers export | Yes |
| isPeopleSearchResult export | Yes |
| BrokerCard.tsx lines | 165 (>40 required) |
| BrokerList.tsx lines | 168 (>60 required) |
| brokers page lines | 54 (>30 required) |
| TypeScript compiles | Yes |
| Build succeeds | Yes |

## Deviations from Plan

### Auto-added (Rule 2 - Missing Critical)

**1. Created Providers wrapper with QueryClientProvider**
- **Found during:** Task 3
- **Issue:** React Query requires QueryClientProvider but project had none
- **Fix:** Created src/app/providers.tsx and wrapped app in layout.tsx
- **Files:** src/app/providers.tsx (new), src/app/layout.tsx (modified)
- **Commit:** 32099f3

**2. Added Badge and Skeleton UI components**
- **Found during:** Task 1
- **Issue:** BrokerCard requires Badge component which didn't exist
- **Fix:** Created shadcn-style Badge and Skeleton components
- **Files:** src/components/ui/badge.tsx, src/components/ui/skeleton.tsx
- **Commit:** 1363983

## User Setup Required

Before using broker discovery:
1. Sign up at https://serper.dev
2. Get API key from Dashboard
3. Add to `.env.local`:
   ```
   SERPER_API_KEY=your_api_key_here
   ```

Note: Free tier includes 2,500 queries/month. Discovery feature works without key (returns empty results).

## Database Migration Required

The brokers table must be seeded with the data from `src/lib/brokers/seed-data.ts`. This will be handled by a future seeding task or migration.

## Next Phase Readiness

Ready for Phase 03 (Opt-out Tracking):
- Broker data available for opt-out request creation
- Query layer ready for broker selection
- Discovery function ready for finding additional brokers

## Key Learnings

1. **Comprehensive seed data:** Including actual opt-out URLs and verification types makes the system usable immediately
2. **Graceful API fallbacks:** Serper discovery returns empty array on failure rather than throwing
3. **React Query integration:** Provides excellent caching and reduces Supabase calls
