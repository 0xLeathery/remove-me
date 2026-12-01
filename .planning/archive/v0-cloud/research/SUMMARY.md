# Project Research Summary

**Project:** Data Broker Removal Automation
**Domain:** Privacy automation / personal data protection
**Researched:** 2026-01-27
**Confidence:** MEDIUM-HIGH

## Executive Summary

Data broker removal automation is a niche but growing privacy protection domain where services help individuals remove their personal information from people-search websites and data aggregators. Expert implementations use browser automation (Playwright) to handle diverse opt-out processes across 100-500+ data broker sites, with AI analysis to adapt to frequently-changing broker interfaces. The core challenge is not one-time removal but continuous monitoring - data reappears within 60-90 days from public records and re-aggregation.

The recommended approach uses Next.js 16 with React 19 for the web interface, Playwright for browser automation, Vercel AI SDK for adaptive page analysis, BullMQ for job orchestration, and PostgreSQL for data persistence. Critical architectural decisions include: encrypted PII vault separate from main database, job-based async processing (removal takes 10-60 seconds per broker), state machine workflow tracking, and recurring scan scheduling built into the core data model. The key differentiator for this implementation is user review and approval before submission - competitors auto-submit without transparency.

The primary risks are: (1) inadequate PII security creating catastrophic breach liability, (2) treating removal as one-time instead of continuous subscription service, (3) anti-bot detection blocking automation at scale, and (4) verification gaps leading to false success metrics. These risks are mitigated by building encryption and scheduling infrastructure in Phase 1, implementing robust anti-detection measures in Phase 2, and treating verification as a first-class feature rather than optional addition. Consumer Reports found most services achieve only 4-65% actual removal rates despite claiming higher success - honest verification and realistic expectations are competitive advantages.

## Key Findings

### Recommended Stack

The modern stack for data broker removal centers on Next.js 16 full-stack framework with React 19, TypeScript 5.7+, and PostgreSQL 16+ database. This combination provides server-side rendering, API routes via Server Actions, and multi-user concurrency support that SQLite cannot handle. Playwright 1.58 is the clear choice for browser automation over Puppeteer due to multi-browser support, auto-wait functionality, and better bot detection evasion through browser context isolation.

**Core technologies:**
- **Next.js 16 + React 19**: Full-stack framework with Turbopack bundler, Server Components, validated by existing open source implementation (visible-cx/databroker_remover)
- **Playwright 1.58**: Browser automation with multi-browser support, context-based isolation, better anti-detection than Puppeteer
- **Vercel AI SDK 6**: Provider-agnostic LLM abstraction supporting Claude/OpenAI/local models with unified API, streaming, and MCP support
- **BullMQ 5.x + Redis 7.4**: Production-proven job queue with cron scheduling, persistence, priority queues, and retry with backoff
- **Prisma ORM 7.2**: Database access with Rust-free architecture (3x faster), improved type generation, mature migration tooling
- **PostgreSQL 16**: Multi-user database with MVCC concurrency, row-level security, built-in encryption support
- **ImapFlow**: Modern email integration for monitoring broker confirmation emails with OAuth2 and IDLE support
- **Auth.js v5**: Next.js-native authentication with database session support and extensible schema

**Version compatibility notes:**
- Next.js 16 requires React 19+
- Prisma 7 supports PostgreSQL 13-16
- BullMQ 5.x requires Redis 6.2+ (7.x recommended)
- Auth.js 5 uses new @auth/prisma-adapter (not @next-auth scope)

**Alternatives considered:**
- Drizzle ORM rejected: lighter but less mature migration tooling for complex schema evolution
- Puppeteer rejected: Chromium-only, no native parallel execution, less active development
- SQLite rejected: single-writer limitation unsuitable for multi-user concurrent removal requests
- Bull (legacy) rejected: maintenance mode only, BullMQ is modern successor

### Expected Features

Data broker removal services have clear table stakes established by DeleteMe, Incogni, and Optery. Users expect automated opt-out submission to 100+ brokers minimum (industry leaders cover 420-850+), status dashboard showing pending/submitted/confirmed per broker, and ongoing monitoring with quarterly or monthly rescans. One-time removal is worthless - data reappears within months.

**Must have (table stakes):**
- Profile intake form for PII collection (name, addresses, phones, emails)
- Data broker list coverage (50-100 for MVP, 200-400 for competitive parity)
- Automated opt-out request submission with per-broker custom logic
- Status dashboard showing removal progress per broker
- Email confirmation tracking and parsing
- Ongoing monitoring/re-scanning (90-day cycles minimum, 30-day for premium)
- Progress reports showing before/after removal statistics

**Should have (competitive advantage):**
- User review before submission (key differentiator - competitors auto-submit)
- AI-powered broker analysis (novel vs hardcoded configs at competitors)
- Visual proof screenshots (Optery does this, builds trust)
- California DROP integration (single request to 500+ CA brokers, live Jan 2026)
- Family/multi-profile support (standard at competitors for $15-32/mo)
- Threat severity indicators per broker (Incogni feature)

**Defer (v2+):**
- Custom removal requests beyond standard broker list (high complexity, premium tier feature)
- ID document handling for brokers requiring verification (security-sensitive)
- International coverage (UK, EU GDPR, Canada, Australia - different legal templates)
- Free tier self-service mode (show exposure without removal)

**Anti-features to avoid:**
- Fully automatic submission without user approval (loses transparency, liability risk)
- SSN collection (massive security liability, most brokers don't need it)
- 100% removal guarantee (legally/technically impossible, data reappears)
- Social media removal (different domain, requires manual account deletion)
- Credit/dark web monitoring (scope creep, well-served by dedicated services)

**Feature dependency chain:**
Profile Intake → Broker Discovery → AI Analysis → User Review (differentiator) → Submission → Email Parsing → Verification → Status Dashboard → Ongoing Monitoring (loops back)

### Architecture Approach

The standard architecture for data broker removal systems uses layered design with presentation (dashboard UI, status tracking), application services (profile management, broker registry, removal orchestration, email parsing), job orchestration layer (Redis/BullMQ with scanner/removal/email/check/notification job types), browser automation layer (Playwright context pool), and data layer (PostgreSQL primary + encrypted PII vault + Redis cache + blob storage for documents).

**Major components:**
1. **Removal Engine** - State machine orchestrating multi-step workflows per broker (PENDING → SEARCHING → FOUND → SUBMITTING → AWAITING_EMAIL → CONFIRMING → COMPLETED/FAILED)
2. **Browser Pool** - Playwright context-based isolation (not full browser instances) for memory efficiency with sufficient isolation, residential proxy rotation, anti-detection measures
3. **Encrypted PII Vault** - Separate AES-256 encrypted storage for sensitive data (SSN, addresses, ID documents), referenced by ID from main database, field-level encryption
4. **LLM Gateway** - Provider-agnostic abstraction enabling swappable AI backends (Claude/OpenAI/Ollama), prevents vendor lock-in, enables cost optimization
5. **Job Queue** - BullMQ-based async processing with cron scheduling for recurring scans, retry with exponential backoff, priority queues for urgent requests
6. **Email Parser** - IMAP monitoring for broker confirmation emails, LLM-based classification and link extraction, triggers next workflow steps

**Key architectural patterns:**
- State machine for removal workflows (explicit transitions, resumable, auditable)
- Context-based browser pooling (shared browser process, isolated contexts per task)
- Provider-agnostic LLM gateway (interface abstraction, runtime provider switching)
- Encrypted PII vault with separation (security boundary, field-level encryption, access logging)
- Declarative broker playbooks (JSON/YAML configs, not hardcoded per-broker logic)

**Project structure:** Separate `services/` (business logic), `workers/` (job processors), `automation/brokers/` (per-broker scripts), `vault/` (PII encryption), `queue/` (job definitions), with clear boundaries enabling testability and horizontal scaling.

### Critical Pitfalls

Research identified six critical pitfalls that differentiate successful from failed implementations, all validated by Consumer Reports study finding most services achieve only 4-65% actual removal despite higher claims.

1. **Treating removal as one-time instead of continuous** - Data reappears within 60-90 days from ongoing collection. Design core architecture around recurring 60-90 day scan cycles, build removal as subscription service not one-shot action. Warning signs: no scheduling infrastructure, terminal state database design, no "last verified absent" timestamp. Address in Phase 1 - data model must include recurrence from day one.

2. **Storing customer PII without defense-in-depth security** - Breach exposes exact data customers hired you to protect. Implement AES-256 encryption at rest from day one, use HSM/cloud KMS for key management, minimize retention (delete ID documents after verification), field-level encryption for most sensitive data, SOC 2 Type II compliance as near-term goal. Warning signs: plaintext PII, single DB user with all access, no retention policy, indefinite document storage. Address in Phase 1 - security cannot be bolted on later.

3. **Hardcoding broker interaction logic** - Brokers change sites frequently, sometimes adversarially. Design declarative playbook system (JSON/YAML broker definitions), separate config from automation logic, build change detection alerts. Warning signs: broker names in if/else chains, no way to add broker without code deployment. Address in Phase 2 - playbook architecture before scaling to many brokers.

4. **Underestimating anti-bot detection sophistication** - 2025-2026 anti-bot uses TLS fingerprinting (JA3/JA4), behavioral biometrics, CDP detection, ML anomaly scoring. Puppeteer-stealth deprecated Feb 2025, Cloudflare detects it. Use residential proxies not datacenter IPs, implement human-in-loop approval adding natural delays, use Playwright with rebrowser patches, add realistic behavioral patterns (mouse jitter, scroll variation), treat CAPTCHA as feature not edge case. Warning signs: >20% failure rates, bot detection in logs. Address in Phase 2-3 - robust anti-detection before scaling.

5. **No verification that removal actually happened** - Systems report "removal requested" but never verify. Consumer Reports found 4-65% actual removal rates. Build verification scans as first-class feature, distinguish "Requested" vs "Pending" vs "Verified Removed" vs "Failed", take before/after screenshots, track per-broker success rates. Warning signs: only tracking "request sent", no screenshots, success metrics based on requests not verified removals. Address in Phase 3 - must be built immediately after basic removal flow.

6. **Ignoring legal compliance until crisis** - CCPA/CPRA, GDPR, state data broker laws, California Delete Act. Consult privacy counsel before launch, understand DROP requirements (Aug 2026 deadline), maintain data processing agreements, document legal basis for each data type, understand you may be classified as "data broker" yourself. Warning signs: inaccurate privacy policy, no DPAs, collecting data "just in case". Address in Phase 1 - legal framework before collecting customer data.

## Implications for Roadmap

Based on combined research findings, the roadmap should follow dependency order prioritizing security and continuous monitoring foundations, then scaling broker coverage, finally adding premium features. Avoid the common mistake of building wide broker coverage before proving core verification loop works.

### Phase 1: Foundation & Security
**Rationale:** Everything depends on secure data storage, authentication, and core data model. Pitfalls 1, 2, and 6 must be addressed before collecting any user data. The data model must include recurrence from day one or face painful migration later.

**Delivers:**
- Database schema with encrypted PII vault (AES-256)
- User authentication (Auth.js) with profile management
- Core data model including removal state machine, recurrence scheduling fields
- Privacy policy, data retention policy, legal compliance framework
- Basic web interface shell (Next.js App Router)

**Addresses (from FEATURES.md):**
- Profile intake form (table stakes)
- Security architecture for PII handling

**Avoids (from PITFALLS.md):**
- Pitfall 2: PII security (encryption at rest, field-level encryption, retention policy)
- Pitfall 6: Legal compliance (counsel consultation, privacy policy, legal basis documentation)
- Pitfall 1: One-time vs continuous (data model includes scheduling, recurrence fields)

**Research needs:** Minimal - well-documented patterns for Next.js auth and Prisma encryption

---

### Phase 2: Browser Automation & Broker Integration
**Rationale:** Prove the core automation approach works with 5-10 high-priority brokers before scaling. Establish playbook architecture and anti-detection measures early. This validates technical feasibility before investing in broad coverage.

**Delivers:**
- Playwright browser pool with context-based isolation
- Anti-detection measures (residential proxies, behavioral patterns, stealth config)
- Declarative broker playbook system (JSON/YAML configs)
- 5-10 initial broker integrations from BADBOOL list (WhitePages, Spokeo, BeenVerified, etc.)
- Basic job queue setup (BullMQ + Redis)
- Manual submission capability (user-triggered, not automated yet)

**Uses (from STACK.md):**
- Playwright 1.58 for browser automation
- BullMQ + Redis for job orchestration
- Residential proxy integration

**Implements (from ARCHITECTURE.md):**
- Browser pool component (context-based pooling pattern)
- Broker playbook architecture (declarative configs)
- Job queue foundation

**Avoids (from PITFALLS.md):**
- Pitfall 3: Hardcoded broker logic (playbook system from start)
- Pitfall 4: Anti-bot detection (residential proxies, stealth config, behavioral patterns)

**Research needs:** HIGH - Per-broker analysis needed for initial 5-10 playbooks. Consider `/gsd:research-phase` for each broker's specific opt-out process, form fields, confirmation flow.

---

### Phase 3: AI Analysis & User Review
**Rationale:** The key differentiator is user review before submission. AI analysis enables adaptive form filling and change detection. Build this before scaling to many brokers so the pattern is established.

**Delivers:**
- LLM gateway with provider abstraction (Claude/OpenAI support)
- AI-powered page analysis (form field identification, button detection)
- User review interface showing proposed removal approach
- Approval workflow (users approve/reject per broker)
- AI-based email confirmation parsing

**Uses (from STACK.md):**
- Vercel AI SDK 6 for LLM abstraction
- @ai-sdk/anthropic and @ai-sdk/openai providers

**Implements (from ARCHITECTURE.md):**
- LLM Gateway component (provider-agnostic interface)
- User review workflow (differentiator feature)

**Addresses (from FEATURES.md):**
- User review before submission (key differentiator)
- AI-powered broker analysis (novel approach)
- Email confirmation parsing (table stakes)

**Research needs:** MEDIUM - Standard LLM integration patterns, but domain-specific prompting for form analysis may need iteration

---

### Phase 4: Submission & Verification Loop
**Rationale:** Complete the end-to-end removal workflow with verification. This is where Pitfall 5 (no verification) is addressed. Build honest success tracking before scaling broker count.

**Delivers:**
- Automated removal job execution workflow
- Email monitoring (IMAP integration with ImapFlow)
- Confirmation link clicking (browser automation triggered by email)
- Verification scans (re-check broker sites to confirm removal)
- Before/after screenshot capture
- Status dashboard with honest states (Requested/Pending/Verified/Failed)
- Per-broker success rate tracking

**Uses (from STACK.md):**
- ImapFlow for email monitoring
- mailparser for email parsing
- Playwright for confirmation link automation

**Implements (from ARCHITECTURE.md):**
- State machine for removal workflows (PENDING → COMPLETED)
- Email parser component
- Verification scan system

**Avoids (from PITFALLS.md):**
- Pitfall 5: No verification (verification scans as first-class feature, honest status reporting)

**Addresses (from FEATURES.md):**
- Automated opt-out requests (table stakes)
- Status dashboard (table stakes)
- Visual proof screenshots (competitive advantage)

**Research needs:** LOW - Email integration is well-documented. State machine pattern is standard.

---

### Phase 5: Expanded Broker Coverage
**Rationale:** Now that core workflow is proven (Phases 1-4), scale to competitive broker coverage. Playbook architecture from Phase 2 makes adding brokers a config operation, not code change.

**Delivers:**
- Expand from 5-10 brokers to 100-200 brokers
- Broker health monitoring (detect site changes)
- Playbook versioning system
- Bulk broker testing harness

**Addresses (from FEATURES.md):**
- Data broker list coverage (100-200 for competitive parity, target 200-400)

**Research needs:** HIGH - Each new broker needs opt-out process research. Batch approach: research 20-30 brokers at a time, implement playbooks, test, repeat. Consider semi-automated playbook generation using AI analysis of broker sites.

---

### Phase 6: Ongoing Monitoring & Scheduling
**Rationale:** Complete the continuous removal loop. This is where the service becomes valuable long-term vs one-shot tool. Addresses Pitfall 1 fully.

**Delivers:**
- Automated 60-90 day rescan scheduling
- Cron-based periodic job triggering (BullMQ schedulers)
- Re-verification after removal to detect data reappearance
- Removal durability tracking per broker
- User notifications for data reappearance

**Implements (from ARCHITECTURE.md):**
- Scheduled job patterns (cron expressions in BullMQ)
- Monitoring loop (scan → removal → verify → schedule rescan)

**Avoids (from PITFALLS.md):**
- Pitfall 1: One-time removal (fully addresses with automated recurring scans)

**Addresses (from FEATURES.md):**
- Ongoing monitoring/re-scanning (table stakes)
- Progress reports (table stakes)

**Research needs:** LOW - Standard scheduling patterns, well-documented in BullMQ

---

### Phase 7: Premium Features & Polish
**Rationale:** Core product is complete and validated. Add competitive differentiators and revenue-generating features.

**Delivers:**
- Family/multi-profile support
- California DROP integration (single request to 500+ CA brokers)
- Threat severity indicators per broker
- Enhanced progress reports and analytics
- Notification system improvements (email, push, in-app)

**Addresses (from FEATURES.md):**
- Family/multi-profile support (competitive feature, revenue driver)
- California DROP integration (differentiator, regulatory advantage)
- Threat severity indicators (competitive feature)

**Research needs:** MEDIUM - California DROP API integration needs specific research. Multi-profile patterns are standard.

---

### Phase Ordering Rationale

**Why security and data model first (Phase 1):**
- PII security cannot be retrofitted - must be architectural foundation
- Data model migration from terminal states to recurring cycles is painful
- Legal compliance must be in place before collecting any user data
- All subsequent phases depend on secure storage and authentication

**Why small broker set before AI (Phase 2 before 3):**
- Proves browser automation viability before investing in AI layer
- Establishes playbook pattern that AI can later enhance
- Validates anti-detection approach with real broker sites
- De-risks technical feasibility early

**Why verification before scale (Phase 4 before 5):**
- Scaling to 200+ brokers without verification creates false success metrics
- Verification workflow must be proven before committing to broad coverage
- Screenshots and state tracking inform playbook improvements
- Honest success rates guide which brokers to prioritize

**Why monitoring after coverage (Phase 6 after 5):**
- Monitoring requires sufficient broker coverage to be valuable
- Scheduling infrastructure built in Phase 1, activated in Phase 6
- Users tolerate manual re-scans early, expect automation at scale

**Dependency order:**
1. Auth + Database (everything depends on this)
2. Browser automation (proves technical approach)
3. AI + User review (key differentiator, enhances automation)
4. Verification (validates the service actually works)
5. Scale brokers (after workflow proven)
6. Automate recurring (after sufficient coverage)
7. Premium features (after core validated)

### Research Flags

**Needs `/gsd:research-phase` during planning:**

- **Phase 2: Broker Integration** - Each broker has unique opt-out process. Need per-broker research for initial 5-10, then batch research for expansion. Highest priority brokers: WhitePages, Spokeo, BeenVerified, PeopleFinders, Intelius (from Big-Ass-Data-Broker-Opt-Out-List)

- **Phase 5: Expanded Coverage** - Batch research needed for 100-200 broker playbooks. Consider semi-automated approach: AI scrapes opt-out pages, generates draft playbooks, human validates

- **Phase 7: California DROP Integration** - Specific API documentation research needed for DROP platform compliance (Aug 2026 deadline)

**Standard patterns (skip research-phase):**

- **Phase 1: Foundation** - Next.js auth, Prisma encryption, database setup are well-documented
- **Phase 3: AI Analysis** - Vercel AI SDK integration is standard, domain-specific prompting can iterate in implementation
- **Phase 4: Verification** - Email integration (IMAP) and state machines are established patterns
- **Phase 6: Monitoring** - BullMQ cron scheduling is well-documented

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Next.js 16, Playwright 1.58, Prisma 7, BullMQ validated by official docs and existing implementations (visible-cx/databroker_remover uses Next.js 16 + React 19). Version compatibility verified. |
| Features | MEDIUM-HIGH | Table stakes clear from competitor analysis (DeleteMe, Incogni, Optery). Consumer Reports study validates verification gaps. User review as differentiator is novel but feasible. |
| Architecture | MEDIUM | Layered architecture patterns are standard (web app + job queue + browser pool). Encrypted PII vault and LLM gateway patterns validated by multiple sources. Specific broker playbook approach is novel but similar to existing config-driven automation. |
| Pitfalls | HIGH | Consumer Reports study directly validates Pitfall 5 (verification gaps with 4-65% actual removal rates). Anti-bot detection research current for 2025-2026 (Puppeteer-stealth deprecation, JA3/JA4 fingerprinting). Data reappearance (Pitfall 1) confirmed by industry sources. |

**Overall confidence:** MEDIUM-HIGH

Research is grounded in official documentation (Next.js, Playwright, BullMQ, AI SDK), validated by working open source implementations, and informed by regulatory sources (California Privacy Agency, Consumer Reports study). Medium confidence areas are architectural patterns specific to this niche domain - fewer public reference architectures, more inference from general patterns.

### Gaps to Address

**Gap 1: Per-broker playbook viability at scale**
- Unknown: Can declarative playbooks handle 200+ brokers with acceptable failure rates, or will many require custom code?
- How to handle: Start with 5-10 most common brokers in Phase 2. Track playbook vs custom code ratio. If >80% require custom code, reconsider architecture in Phase 5.
- Mitigation: AI fallback can compensate for playbook limitations. LLM can analyze changed pages dynamically.

**Gap 2: Anti-bot detection arms race**
- Unknown: How quickly will brokers adapt anti-detection measures specifically targeting privacy services?
- How to handle: Monitor block rates per broker. Budget for ongoing anti-detection R&D. Human-in-loop (user approval) provides natural behavioral patterns that are hard to detect.
- Mitigation: User review workflow (Phase 3) doubles as anti-detection measure by adding human approval delays.

**Gap 3: California DROP API specifics**
- Unknown: DROP platform API documentation not yet public (launches Jan 2026, full adoption Aug 2026). Integration approach uncertain.
- How to handle: Phase 7 includes DROP integration. By then, API docs should be available and early adopters will have documented patterns.
- Mitigation: Traditional broker-by-broker approach still works for CA brokers until DROP integration complete.

**Gap 4: Email confirmation reliability**
- Unknown: What percentage of brokers send email confirmations vs instant removal vs manual review? How reliable is IMAP polling vs webhook approach?
- How to handle: Phase 4 implements email monitoring. Track confirmation receipt rates per broker. May need hybrid approach (email for some, site re-checking for others).
- Mitigation: Verification scans (Phase 4) don't depend solely on email - re-check broker sites directly.

**Gap 5: LLM cost and latency at scale**
- Unknown: Cost per removal with AI analysis. Latency impact on user experience.
- How to handle: Track costs and latency in Phase 3. Cache analysis results aggressively (broker pages don't change daily). Consider local models for common patterns.
- Mitigation: LLM gateway abstraction (Phase 3) enables provider switching and local model fallback for cost optimization.

## Sources

### Primary (HIGH confidence)
- [Next.js 16 Official Blog](https://nextjs.org/blog/next-16) - Stack validation, Turbopack, React 19 support
- [Prisma 7.0 Announcement](https://www.prisma.io/blog/announcing-prisma-orm-7-0-0) - Stack validation, Rust-free architecture
- [Playwright Official Documentation](https://playwright.dev/) - Browser automation patterns, context pooling
- [BullMQ Documentation](https://docs.bullmq.io/) - Job queue patterns, scheduling
- [Vercel AI SDK Blog](https://vercel.com/blog/ai-sdk-6) - LLM abstraction, MCP support
- [Consumer Reports Data Removal Study](https://www.consumerreports.org/electronics/personal-information/services-that-delete-data-from-people-search-sites-review-a2705843415/) - Pitfall validation, 4-65% actual removal rates
- [California DROP Platform](https://privacy.ca.gov/drop/) - Regulatory requirements, Aug 2026 deadline
- [visible-cx/databroker_remover GitHub](https://github.com/visible-cx/databroker_remover) - Next.js 16 + React 19 validation

### Secondary (MEDIUM confidence)
- [Security.org Data Removal Services 2026](https://www.security.org/data-removal/best/) - Feature analysis, competitor benchmarking
- [Scaling Headless Browsers Article](https://dev.to/deepak_mishra_35863517037/scaling-headless-browsers-managing-contexts-vs-instances-1d73) - Browser pooling patterns
- [Web Scraping 2025: Bot Detection](https://medium.com/@sohail_saifii/web-scraping-in-2025-bypassing-modern-bot-detection-fcab286b117d) - Anti-bot detection current state
- [Multi-tenant Data Isolation](https://medium.com/@justhamade/architecting-secure-multi-tenant-data-isolation-d8f36cb0d25e) - PII vault patterns
- [Big-Ass-Data-Broker-Opt-Out-List](https://github.com/yaelwrites/Big-Ass-Data-Broker-Opt-Out-List) - Broker coverage reference
- [CalMatters DROP Coverage](https://calmatters.org/economy/technology/2026/01/californians-block-personal-data/) - Regulatory context

### Tertiary (LOW confidence - needs validation)
- Competitor feature comparisons (DeleteMe, Incogni, Optery) - Pricing and tier details subject to change
- Community blog posts on anti-detection - Techniques evolve rapidly, validation needed during implementation
- Email parsing services (mailparser.io) - Commercial reference, alternatives should be evaluated

---

*Research completed: 2026-01-27*
*Ready for roadmap: yes*
