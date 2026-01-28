# Roadmap: DataBrokerRemover

## Overview

This roadmap delivers an automated data broker removal system in 8 phases, progressing from secure foundation through browser automation, AI analysis, user review workflow, submission, verification, and finally premium features. The architecture prioritizes security (encryption at rest from day one), verifiable outcomes (honest tracking of actual removals vs requests), and user control (review before submission). Phases are ordered by dependency: authentication enables profile storage, broker database enables analysis, analysis enables review, review enables submission, submission enables verification, verification enables monitoring.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Foundation & Security** - Authentication, encryption, and user profile management
- [x] **Phase 2: Broker Discovery** - Data broker database with removal process metadata
- [x] **Phase 3: AI Analysis** - LLM-powered page analysis and removal approach generation
- [x] **Phase 4: User Review** - Approval workflow for removal requests
- [x] **Phase 5: Submission Engine** - Browser automation and removal request submission
- [ ] **Phase 6: Verification & Dashboard** - Email parsing, site re-checks, and status UI
- [ ] **Phase 7: Ongoing Monitoring** - Recurring scans and reappearance handling
- [ ] **Phase 8: Family & California DROP** - Multi-profile support and regulatory integration

## Phase Details

### Phase 1: Foundation & Security
**Goal**: Users can create accounts and securely store their personal information for removal requests
**Depends on**: Nothing (first phase)
**Requirements**: PROF-01, PROF-02, PROF-03, PROF-04, PROF-05, PROF-06
**Success Criteria** (what must be TRUE):
  1. User can create account with email and password and log in
  2. User session persists across browser refresh (stays logged in)
  3. User can input personal information (name, addresses, phone numbers, emails)
  4. User can upload identity documents for brokers requiring verification
  5. Personal data and documents are encrypted at rest (not readable in database directly)
**Plans**: 5 plans

Plans:
- [x] 01-01-PLAN.md - Project setup, Supabase integration, magic link auth flow
- [x] 01-02-PLAN.md - TDD encryption module (AES-256-GCM, PBKDF2 key derivation)
- [x] 01-03-PLAN.md - Database schema, TypeScript types, Zod validation schemas
- [x] 01-04-PLAN.md - Onboarding wizard with address validation and encrypted save
- [x] 01-05-PLAN.md - Profile view, inline editing, encrypted document upload

### Phase 2: Broker Discovery
**Goal**: App maintains a comprehensive database of data brokers with removal process information
**Depends on**: Phase 1
**Requirements**: DISC-01, DISC-02, DISC-03
**Success Criteria** (what must be TRUE):
  1. App displays list of 50-100 known data brokers (seeded database)
  2. App can discover new data brokers through web search
  3. Each broker has stored removal process metadata (form URL, required fields, method)
**Plans**: 4 plans

Plans:
- [x] 02-01-PLAN.md - Broker database schema, TypeScript types, Zod validation
- [x] 02-02-PLAN.md - Seed data (50+ brokers), query layer, discovery function, broker list UI
- [x] 02-03-PLAN.md - Gap closure: Database seeding migration (INSERT 59 brokers)
- [x] 02-04-PLAN.md - Gap closure: Discovery API route and UI button

### Phase 3: AI Analysis
**Goal**: AI can analyze broker removal pages and propose removal approaches
**Depends on**: Phase 2
**Requirements**: ANAL-01, ANAL-02, ANAL-03, ANAL-04
**Success Criteria** (what must be TRUE):
  1. AI analyzes a broker removal page and identifies form fields
  2. AI proposes removal approach (form fill, email, document upload) for a broker
  3. User can configure AI provider (switch between Claude, OpenAI, or local LLM)
  4. Approved removal approaches are saved and reused for future requests
**Plans**: 6 plans

Plans:
- [x] 03-01-PLAN.md - Database schema and TypeScript types for AI settings and removal approaches
- [x] 03-02-PLAN.md - Page capture module (Playwright + Cheerio) for HTML/screenshot extraction
- [x] 03-03-PLAN.md - Provider registry with encrypted API key support and settings API
- [x] 03-04-PLAN.md - Settings UI (SKIPPED - architectural refactor to app-level AI config)
- [x] 03-05-PLAN.md - Analysis schemas, prompts, and LLM orchestrator
- [x] 03-06-PLAN.md - Analysis API endpoint and approach storage layer

### Phase 4: User Review
**Goal**: Users review and approve removal approaches before any submission occurs
**Depends on**: Phase 3
**Requirements**: REVW-01, REVW-02, REVW-03, REVW-04
**Success Criteria** (what must be TRUE):
  1. User sees proposed removal approach before any submission happens
  2. User can approve individual removal requests
  3. User can batch approve multiple requests at once
  4. User can reject or skip specific brokers
**Plans**: 4 plans

Plans:
- [x] 04-01-PLAN.md - Database schema (removal_status enum, user_settings table) and TypeScript types
- [x] 04-02-PLAN.md - Settings API (GET/PATCH /api/settings with upsert pattern)
- [x] 04-03-PLAN.md - Approval API routes (approve, reject, skip endpoints)
- [x] 04-04-PLAN.md - Review queue UI (ApproachCard, ReviewQueue, /review page)

### Phase 5: Submission Engine
**Goal**: App submits approved removal requests via browser automation, email, or document upload
**Depends on**: Phase 4
**Requirements**: SUBM-01, SUBM-02, SUBM-03, SUBM-04, SUBM-05
**Success Criteria** (what must be TRUE):
  1. App submits web form removal requests via headless browser
  2. App sends email removal requests to brokers
  3. App uploads identity documents when broker requires verification
  4. App handles multi-step removal workflows (confirmation pages, CAPTCHA guidance)
  5. Failed submissions are automatically retried with exponential backoff
**Plans**: 7 plans

Plans:
- [x] 05-01-PLAN.md - Database schema (submissions table) and TypeScript types
- [x] 05-02-PLAN.md - Inngest setup (client, API route, event types)
- [x] 05-03-PLAN.md - Form filler module and submission database queries
- [x] 05-04-PLAN.md - Email sender module with Resend and React Email template
- [x] 05-05-PLAN.md - CAPTCHA solver and Inngest submission functions
- [x] 05-06-PLAN.md - Progress tracking, batch orchestration, and start/cancel APIs
- [x] 05-07-PLAN.md - Gap closure: Document upload handler and exponential backoff

### Phase 6: Verification & Dashboard
**Goal**: App verifies removals actually happened and displays comprehensive status to users
**Depends on**: Phase 5
**Requirements**: VERF-01, VERF-02, VERF-03, VERF-04, DASH-01, DASH-02, DASH-03, DASH-04
**Success Criteria** (what must be TRUE):
  1. App connects to user email and parses removal confirmation messages
  2. App periodically re-checks broker sites to verify data is actually removed
  3. App captures before/after screenshots as proof of removal
  4. Verification status is tracked per broker (pending/confirmed/failed states)
  5. User sees status dashboard showing all brokers and their removal status
  6. Dashboard shows counts: pending, submitted, confirmed, failed
  7. User receives notification when removal is confirmed
  8. User receives progress report emails (weekly/monthly summary option)
**Plans**: TBD

Plans:
- [ ] 06-01: TBD
- [ ] 06-02: TBD
- [ ] 06-03: TBD

### Phase 7: Ongoing Monitoring
**Goal**: App automatically re-scans for data reappearance and triggers new removal workflows
**Depends on**: Phase 6
**Requirements**: MONR-01, MONR-02, MONR-03
**Success Criteria** (what must be TRUE):
  1. App automatically re-scans broker sites on 60-90 day cycles
  2. New data appearances automatically trigger new removal workflow
  3. User can configure scan frequency (weekly, monthly, quarterly)
**Plans**: TBD

Plans:
- [ ] 07-01: TBD
- [ ] 07-02: TBD

### Phase 8: Family & California DROP
**Goal**: Multiple family members can use the app, and users can leverage California DELETE Request platform
**Depends on**: Phase 7
**Requirements**: FMLY-01, FMLY-02, FMLY-03, FMLY-04, DROP-01, DROP-02, DROP-03
**Success Criteria** (what must be TRUE):
  1. Account owner can add family member profiles
  2. Each family member has their own personal data (separate PII)
  3. Family members share the broker database (no duplication)
  4. Dashboard shows removal status per family member
  5. App integrates with California DELETE Request (DROP) platform
  6. User can submit single DROP request covering 500+ CA-registered brokers
  7. DROP submission status is tracked separately from individual broker requests
**Plans**: TBD

Plans:
- [ ] 08-01: TBD
- [ ] 08-02: TBD
- [ ] 08-03: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation & Security | 5/5 | Complete | 2026-01-27 |
| 2. Broker Discovery | 4/4 | Complete | 2026-01-27 |
| 3. AI Analysis | 6/6 | Complete | 2026-01-28 |
| 4. User Review | 4/4 | Complete | 2026-01-28 |
| 5. Submission Engine | 7/7 | Complete | 2026-01-28 |
| 6. Verification & Dashboard | 0/3 | Not started | - |
| 7. Ongoing Monitoring | 0/2 | Not started | - |
| 8. Family & California DROP | 0/3 | Not started | - |

---
*Roadmap created: 2026-01-27*
*Depth: comprehensive*
*Requirements coverage: 40/40 mapped*
