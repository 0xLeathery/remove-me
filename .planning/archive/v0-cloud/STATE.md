# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-01-27)

**Core value:** Automated, verified removal of personal information from data brokers
**Current focus:** Phase 5 - Submission Engine

## Current Position

Phase: 5 of 8 (Submission Engine)
Plan: 7 of 7 in current phase (gap closure plan)
Status: Phase complete (all gaps closed)
Last activity: 2026-01-28 - Completed 05-07-PLAN.md (Gap Closure - Document Upload & Backoff)

Progress: [█████████████████████] 100%

## Performance Metrics

**Velocity:**
- Total plans completed: 26
- Average duration: 5 min
- Total execution time: 2.1 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01-foundation-security | 5/5 | 46 min | 9 min |
| 02-broker-discovery | 4/4 | 18 min | 5 min |
| 03-ai-analysis | 6/6 | 21 min | 4 min |
| 04-user-review | 4/4 | 15 min | 4 min |
| 05-submission-engine | 7/7 | 19 min | 3 min |

**Recent Trend:**
- Last 5 plans: 05-02 (2 min), 05-04 (3 min), 05-03 (2 min), 05-06 (2 min), 05-07 (6 min)
- Trend: Consistent

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Lazy CAPTCHA solver instantiation for serverless compatibility
- 4 concurrent submissions per user, 10s per-broker throttle
- CAPTCHA solving as separate Inngest step for failure isolation
- Used @supabase/ssr patterns from official docs for Next.js App Router compatibility
- POST method for logout route to prevent CSRF via link injection
- Middleware matches specific protected paths rather than global pattern
- Web Crypto API for all cryptographic operations (no external crypto libraries)
- 600k PBKDF2 iterations per OWASP 2023 recommendation
- Keys extractable for testing purposes
- Encryption salt stored per-profile, auto-generated on user signup via trigger
- Count limits enforced at both database (triggers) and application (Zod) layers
- Separate type files for decrypted vs encrypted data
- User ID as encryption passphrase (consistent across sessions)
- Zustand persist for wizard state (localStorage)
- Delete-and-reinsert pattern for updating profile arrays
- AlertDialog confirmation before all profile edits
- Documents stored as {userId}/{uuid}.encrypted in Supabase Storage
- IV prepended to encrypted document blob (first 12 bytes)
- Shared RLS for brokers: readable by all authenticated users (not user-specific)
- Fuzzy search via pg_trgm with configurable similarity threshold
- Domain as unique constraint to prevent duplicate broker entries
- React Query for broker data fetching with 5-minute stale time
- Server-side only for Serper discovery (API key security)
- API route decrypts profile server-side using same crypto modules as client
- Optional address used for city/state discovery context
- One ai_settings row per user (UNIQUE constraint)
- One active removal_approach per broker (UNIQUE constraint)
- Shared RLS for removal_approaches (all authenticated can read)
- Archive to approach_versions on field/action/confidence changes
- Browser per-request for serverless compatibility (no global Playwright instance)
- Cheerio 1.x uses domhandler Element type (deprecated @types/cheerio)
- Form hash excludes CSRF tokens and dynamic hidden fields
- Preserve existing API key on partial settings update (better UX)
- Ollama provider works without API key (local deployment)
- generateObject with Zod schema for AI SDK structured output (not Output.object)
- Archive current approach version before update (maintains full history)
- Reset is_approved on approach update (changed analysis needs re-verification)
- Return cached approved approach unless forceReanalyze (avoid redundant LLM calls)
- Keep is_approved column for backward compatibility; status becomes source of truth
- Settings created on-demand via upsert pattern, not via trigger
- Auto-approve threshold constrained to 0.5-1.0 range
- Upsert pattern for settings with 23505 race condition handling
- Ensure settings exist before update via getOrCreateSettings call
- Batch approve supports 1-100 IDs for Approve All functionality
- Individual updates in batch for per-item error tracking
- Status timestamp fields (approved_at, rejected_at, skipped_at) tracked separately
- One-click approve/skip without confirmation dialogs per CONTEXT.md
- Reject button in expanded view to require deliberate action
- Force dynamic rendering on /review page for React Query with Supabase
- PostgreSQL enum for submission_status (type safety at database level)
- UNIQUE(approach_id, user_id) constraint for one submission per approach per user
- No DELETE RLS policy for submissions (audit preservation)
- Inline HTML for email simplicity with React Email template for future enhancement
- Reply-to tracking@removeapp.com for broker response aggregation
- Plain text email fallback for maximum client compatibility
- Fresh browser instance per form submission request (serverless-safe)
- CAPTCHA detection before filling fields (avoid wasted effort)
- Human-like delays 100-400ms between fields (bot evasion)
- User concurrency limit of 1 batch at a time per user
- Only approved approaches can be submitted
- Cancel only affects pending/submitting status
- Service role client for Inngest functions (cookie-based auth not available)
- Base64 encode documents between Inngest steps (ArrayBuffer not serializable)
- Inngest Cloud handles exponential backoff by default (SDK v3.x retries is just a number)

### Pending Todos

- User must configure Supabase project before testing auth flow (see 01-01-SUMMARY.md)
- User must apply database migrations to Supabase project:
  - `supabase/migrations/001_profiles.sql`
  - `supabase/migrations/002_add_name_ivs.sql`
  - `supabase/migrations/003_brokers.sql`
  - `supabase/migrations/005_ai_settings.sql`
  - `supabase/migrations/006_removal_approaches.sql`
  - `supabase/migrations/007_removal_status.sql`
  - `supabase/migrations/008_user_settings.sql`
  - `supabase/migrations/009_submissions.sql`
- User must configure Google Address Validation API for strict address validation (optional - mock used in dev)
- User must create Supabase Storage bucket "documents" with private access and RLS policy
- User must apply broker seed migration: `supabase/migrations/004_seed_brokers.sql`
- User must set SERPER_API_KEY in .env.local for broker discovery feature (optional)
- User must set AI_PROVIDER and corresponding API key env vars for AI analysis
- User must set RESEND_API_KEY in .env.local for email submission feature
- User must configure sending domain in Resend Dashboard (or use onboarding.resend.dev for testing)
- User must set CAPTCHA_API_KEY in .env.local for 2captcha CAPTCHA solving (optional)
- User must set SUPABASE_SERVICE_ROLE_KEY in .env.local for admin operations (Inngest functions)

### Blockers/Concerns

Research notes from .planning/research/SUMMARY.md:
- Phase 2 (Broker Discovery): COMPLETE - 59 brokers seeded with opt-out metadata
- Phase 5 (Submission): Anti-bot detection arms race is ongoing concern
- Phase 8 (California DROP): API documentation not yet public, may need adaptation

## Session Continuity

Last session: 2026-01-28
Stopped at: Completed 05-07-PLAN.md (Gap Closure - Document Upload & Backoff)
Resume file: None

---
*Next step: Phase 5 complete with all gaps closed. Begin Phase 6 planning.*
