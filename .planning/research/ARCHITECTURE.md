# Architecture Research

**Domain:** Data Broker Removal Automation System
**Researched:** 2026-01-27
**Confidence:** MEDIUM (patterns derived from multiple sources; this is a niche domain with limited public reference architectures)

## Standard Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           PRESENTATION LAYER                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐        │
│  │  Dashboard  │  │   Profile   │  │   Broker    │  │   Family    │        │
│  │     UI      │  │  Manager    │  │   Status    │  │   Accounts  │        │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘        │
│         │                │                │                │                │
├─────────┴────────────────┴────────────────┴────────────────┴────────────────┤
│                              API GATEWAY                                     │
│              (Auth, Rate Limiting, Request Routing)                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                           APPLICATION LAYER                                  │
├───────────┬───────────┬───────────┬───────────┬───────────┬─────────────────┤
│  Profile  │  Broker   │  Removal  │   Email   │  Notifi-  │    LLM          │
│  Service  │  Registry │  Engine   │  Parser   │  cation   │   Gateway       │
│           │           │           │           │  Service  │                 │
├───────────┴───────────┴─────┬─────┴───────────┴───────────┴─────────────────┤
│                             │                                                │
│                      JOB ORCHESTRATION LAYER                                 │
│  ┌──────────────────────────┴──────────────────────────────────────────┐    │
│  │                    Job Queue (Redis/BullMQ)                          │    │
│  │  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐   │    │
│  │  │ Scanner │  │ Removal │  │  Email  │  │  Check  │  │ Notif.  │   │    │
│  │  │  Jobs   │  │  Jobs   │  │  Jobs   │  │  Jobs   │  │  Jobs   │   │    │
│  │  └─────────┘  └─────────┘  └─────────┘  └─────────┘  └─────────┘   │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
├─────────────────────────────────────────────────────────────────────────────┤
│                        BROWSER AUTOMATION LAYER                              │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                     Playwright Browser Pool                          │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐            │    │
│  │  │ Context  │  │ Context  │  │ Context  │  │ Context  │ (isolated) │    │
│  │  │    1     │  │    2     │  │    3     │  │    N     │            │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘            │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
├─────────────────────────────────────────────────────────────────────────────┤
│                              DATA LAYER                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │   Primary    │  │  Encrypted   │  │    Redis     │  │    Blob      │    │
│  │   Database   │  │  PII Vault   │  │    Cache     │  │   Storage    │    │
│  │  (Postgres)  │  │              │  │              │  │  (Documents) │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|------------------------|
| **Dashboard UI** | User-facing interface for status, history, and management | React/Next.js SPA |
| **Profile Manager** | CRUD operations for user profiles and PII data | REST API with encrypted storage |
| **Broker Registry** | Catalog of data brokers with opt-out procedures | Database-backed registry with versioning |
| **Removal Engine** | Orchestrates removal workflows per broker | State machine with job queue |
| **Email Parser** | Monitors inbox for confirmation emails | IMAP poller or webhook receiver |
| **Notification Service** | Multi-channel alerts (email, push, in-app) | Event-driven with templates |
| **LLM Gateway** | Abstracts AI providers for page analysis | Provider-agnostic interface |
| **Job Queue** | Manages async tasks with retry/scheduling | Redis-backed (BullMQ) |
| **Browser Pool** | Manages Playwright contexts for automation | Context-per-task model |
| **Encrypted PII Vault** | Secure storage for sensitive personal data | AES-256 encrypted, separate from main DB |

## Recommended Project Structure

```
src/
├── api/                    # HTTP API layer
│   ├── routes/             # Route definitions
│   ├── middleware/         # Auth, validation, error handling
│   └── controllers/        # Request handlers
├── services/               # Business logic
│   ├── profile/            # Profile management
│   ├── broker/             # Broker registry & operations
│   ├── removal/            # Removal workflow orchestration
│   ├── email/              # Email parsing & monitoring
│   ├── notification/       # Multi-channel notifications
│   └── llm/                # LLM gateway abstraction
├── workers/                # Background job processors
│   ├── scanner.worker.ts   # Profile scanning jobs
│   ├── removal.worker.ts   # Opt-out submission jobs
│   ├── email.worker.ts     # Email processing jobs
│   └── check.worker.ts     # Verification/status check jobs
├── automation/             # Browser automation
│   ├── browser-pool.ts     # Playwright context management
│   ├── stealth/            # Anti-detection measures
│   ├── brokers/            # Per-broker automation scripts
│   │   ├── whitepages.ts
│   │   ├── spokeo.ts
│   │   └── ...
│   └── utils/              # Page interaction helpers
├── vault/                  # Encrypted PII storage
│   ├── encryption.ts       # AES-256 crypto operations
│   ├── key-management.ts   # Key rotation, derivation
│   └── pii-store.ts        # Encrypted CRUD operations
├── db/                     # Database layer
│   ├── migrations/         # Schema migrations
│   ├── models/             # ORM models
│   └── repositories/       # Data access patterns
├── queue/                  # Job queue configuration
│   ├── queues.ts           # Queue definitions
│   ├── schedulers.ts       # Cron job definitions
│   └── processors.ts       # Job processing logic
├── config/                 # Configuration
│   ├── database.ts
│   ├── redis.ts
│   ├── llm.ts              # LLM provider configs
│   └── brokers.ts          # Broker registry config
└── shared/                 # Shared utilities
    ├── types/              # TypeScript types
    ├── errors/             # Custom error classes
    └── utils/              # Common utilities
```

### Structure Rationale

- **`services/`:** Business logic separated from API layer for testability and reuse across workers
- **`workers/`:** Dedicated worker files for each job type; scales horizontally
- **`automation/brokers/`:** Each broker gets its own script; new brokers added without touching core code
- **`vault/`:** PII encryption isolated from main data layer; clear security boundary
- **`queue/`:** Job queue abstracted; can swap BullMQ for alternatives without touching workers

## Architectural Patterns

### Pattern 1: Provider-Agnostic LLM Gateway

**What:** Abstract LLM providers behind a unified interface to enable swappable AI backends
**When to use:** When supporting Claude, OpenAI, and local LLMs (via Ollama/LM Studio)
**Trade-offs:** Additional abstraction layer, but prevents vendor lock-in and enables cost optimization

**Example:**
```typescript
// llm/gateway.ts
interface LLMProvider {
  analyze(prompt: string, content: string): Promise<AnalysisResult>;
  extractData(page: PageContent): Promise<ExtractedData>;
}

// llm/providers/anthropic.ts
class AnthropicProvider implements LLMProvider {
  async analyze(prompt: string, content: string): Promise<AnalysisResult> {
    return await this.client.messages.create({
      model: 'claude-sonnet-4-20250514',
      messages: [{ role: 'user', content: `${prompt}\n\n${content}` }]
    });
  }
}

// llm/providers/ollama.ts
class OllamaProvider implements LLMProvider {
  async analyze(prompt: string, content: string): Promise<AnalysisResult> {
    return await this.client.chat({
      model: this.modelName,
      messages: [{ role: 'user', content: `${prompt}\n\n${content}` }]
    });
  }
}

// Usage: configured via environment, swappable at runtime
const llm = LLMGateway.create(config.llm.provider);
const result = await llm.analyze('Find opt-out link', pageHtml);
```

### Pattern 2: Context-Based Browser Pooling

**What:** Use Playwright browser contexts (not full browser instances) for isolation with efficiency
**When to use:** Running multiple simultaneous broker interactions
**Trade-offs:** Shared browser process reduces memory; contexts provide sufficient isolation for this use case

**Example:**
```typescript
// automation/browser-pool.ts
class BrowserPool {
  private browser: Browser;
  private contextPool: Map<string, BrowserContext> = new Map();

  async getContext(taskId: string, options?: ContextOptions): Promise<BrowserContext> {
    // Create isolated context for each task
    const context = await this.browser.newContext({
      userAgent: this.rotateUserAgent(),
      viewport: { width: 1920, height: 1080 },
      ...options
    });
    this.contextPool.set(taskId, context);
    return context;
  }

  async releaseContext(taskId: string): Promise<void> {
    const context = this.contextPool.get(taskId);
    if (context) {
      await context.close();
      this.contextPool.delete(taskId);
    }
  }
}
```

### Pattern 3: State Machine for Removal Workflows

**What:** Model each removal as a state machine tracking progress through broker-specific steps
**When to use:** Tracking multi-step opt-out processes that span minutes to days
**Trade-offs:** More complex than simple status flags, but essential for reliability and resumability

**Example:**
```typescript
// services/removal/states.ts
enum RemovalState {
  PENDING = 'pending',
  SEARCHING = 'searching',
  FOUND = 'found',
  SUBMITTING = 'submitting',
  AWAITING_EMAIL = 'awaiting_email',
  CONFIRMING = 'confirming',
  COMPLETED = 'completed',
  FAILED = 'failed',
  NOT_FOUND = 'not_found'
}

interface RemovalJob {
  id: string;
  profileId: string;
  brokerId: string;
  state: RemovalState;
  attempts: number;
  lastError?: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

// State transitions are explicit and auditable
const transitions: Record<RemovalState, RemovalState[]> = {
  [RemovalState.PENDING]: [RemovalState.SEARCHING],
  [RemovalState.SEARCHING]: [RemovalState.FOUND, RemovalState.NOT_FOUND, RemovalState.FAILED],
  [RemovalState.FOUND]: [RemovalState.SUBMITTING],
  [RemovalState.SUBMITTING]: [RemovalState.AWAITING_EMAIL, RemovalState.COMPLETED, RemovalState.FAILED],
  [RemovalState.AWAITING_EMAIL]: [RemovalState.CONFIRMING, RemovalState.FAILED],
  [RemovalState.CONFIRMING]: [RemovalState.COMPLETED, RemovalState.FAILED],
  // Terminal states
  [RemovalState.COMPLETED]: [],
  [RemovalState.FAILED]: [RemovalState.PENDING], // Retry
  [RemovalState.NOT_FOUND]: []
};
```

### Pattern 4: Encrypted PII Vault with Separation

**What:** Store PII in a separate encrypted store, referencing by ID from main database
**When to use:** Any system storing SSN, addresses, identity documents
**Trade-offs:** Performance overhead for encryption/decryption; essential for security compliance

**Example:**
```typescript
// vault/pii-store.ts
class PIIVault {
  private encryptionKey: Buffer; // Derived per-user or per-tenant

  async store(userId: string, data: PersonalInfo): Promise<string> {
    const vaultId = generateSecureId();
    const encrypted = await this.encrypt(JSON.stringify(data));
    await this.db.insert('pii_vault', {
      id: vaultId,
      userId,
      encryptedData: encrypted,
      createdAt: new Date()
    });
    return vaultId;
  }

  async retrieve(vaultId: string, userKey: Buffer): Promise<PersonalInfo> {
    const record = await this.db.findById('pii_vault', vaultId);
    const decrypted = await this.decrypt(record.encryptedData, userKey);
    return JSON.parse(decrypted);
  }

  private async encrypt(plaintext: string): Promise<Buffer> {
    // AES-256-GCM with random IV
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    // ... implementation
  }
}

// Main database only stores reference
interface Profile {
  id: string;
  userId: string;
  name: string; // Non-sensitive
  piiVaultId: string; // Reference to encrypted vault
}
```

## Data Flow

### Request Flow

```
[User Action: Add Profile]
    ↓
[API Gateway] → [Auth Middleware] → [Profile Controller]
    ↓
[Profile Service] → [PIIVault.store()] → [Encrypted Storage]
    ↓
[Profile Repository] → [Database] (stores non-sensitive + vaultId)
    ↓
[Queue.add('scan-brokers', profileId)]
    ↓
[Response: Profile Created, Scan Queued]
```

### Removal Job Flow

```
[Scheduled Job: Scan Brokers]
    ↓
[Scanner Worker picks up job]
    ↓
[BrowserPool.getContext()] → [Navigate to Broker Search]
    ↓
[LLM Gateway: Analyze search results]
    ↓
[If found] → [Update state: FOUND] → [Queue removal job]
    ↓
[Removal Worker picks up job]
    ↓
[BrowserPool.getContext()] → [Navigate to Opt-Out Form]
    ↓
[LLM Gateway: Identify form fields, submit button]
    ↓
[Fill form with PII from vault] → [Submit]
    ↓
[Update state: AWAITING_EMAIL]
    ↓
[Email Worker monitors inbox]
    ↓
[Confirmation email received] → [Parse verification link]
    ↓
[Queue confirmation job] → [Update state: CONFIRMING]
    ↓
[Browser clicks verification link]
    ↓
[Update state: COMPLETED] → [Notification Service: Alert User]
```

### Email Processing Flow

```
[Email Worker: Poll IMAP every 60s]
    ↓
[New emails received]
    ↓
[For each email:]
    ↓
[LLM Gateway: Is this a broker confirmation?]
    ├─ No → Skip
    └─ Yes → [Extract broker, verification link, action required]
         ↓
    [Match to pending removal job by broker + user]
         ↓
    [Update job with email data]
         ↓
    [Queue next action (click link, respond, etc.)]
```

### Key Data Flows Summary

1. **Profile Creation Flow:** User data → Encrypted vault → Profile record → Scan jobs queued
2. **Broker Scan Flow:** Profile → Browser automation → LLM analysis → Results stored
3. **Removal Flow:** Found record → Form submission → Email confirmation → Verification
4. **Status Check Flow:** Periodic re-scan → Compare to previous → Detect re-listing

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 1-10 users (self-hosted) | Single instance, SQLite acceptable, single browser instance |
| 10-100 users | PostgreSQL, Redis for queue, 2-4 browser contexts concurrent |
| 100-1000 users | Horizontal worker scaling, multiple browser pool instances, dedicated queue |
| 1000+ users | Kubernetes deployment, distributed browser pools (Browserless), read replicas |

### Scaling Priorities

1. **First bottleneck: Browser automation** - Each context uses significant memory (50-100MB). Scale by adding worker nodes with their own browser instances. Consider cloud browser services (Browserless.io) at scale.

2. **Second bottleneck: LLM API rate limits** - Cache analysis results aggressively. Consider local models for common patterns. Implement request queuing with backpressure.

3. **Third bottleneck: Email processing** - IMAP polling doesn't scale well. At scale, consider webhook-based email services (EmailEngine, Mailgun) for real-time processing.

## Anti-Patterns

### Anti-Pattern 1: Storing PII in Main Database

**What people do:** Store SSN, addresses, and identity documents alongside other application data
**Why it's wrong:** Single breach exposes everything; complicates compliance; makes audit trails harder
**Do this instead:** Separate encrypted vault with its own access controls, referenced by ID

### Anti-Pattern 2: Browser Instance per Job

**What people do:** Launch a new browser process for each automation task
**Why it's wrong:** Each browser instance uses 200-500MB RAM; startup takes seconds; quickly exhausts resources
**Do this instead:** Reuse browser instances with isolated contexts; context creation is milliseconds and uses minimal memory

### Anti-Pattern 3: Synchronous Removal Processing

**What people do:** Process opt-out requests synchronously in API request handlers
**Why it's wrong:** Browser automation takes 10-60 seconds per broker; users experience timeouts; no retry capability
**Do this instead:** Queue all automation work; respond immediately with job ID; poll for status

### Anti-Pattern 4: Hardcoded Broker Scripts

**What people do:** Embed XPath selectors and URLs directly in automation code
**Why it's wrong:** Brokers change their sites frequently; changes require code deployments
**Do this instead:** Store broker configurations in database with versioning; allow updates without redeployment; use LLM as fallback for changed pages

### Anti-Pattern 5: Single LLM Provider

**What people do:** Hardcode OpenAI or Anthropic API calls throughout the codebase
**Why it's wrong:** Vendor lock-in; no fallback if provider is down; can't optimize costs
**Do this instead:** LLM gateway with provider abstraction; configurable per-task provider selection

### Anti-Pattern 6: Polling Without Backpressure

**What people do:** Poll all broker sites simultaneously on a fixed schedule
**Why it's wrong:** Rate limiting, IP blocks, resource exhaustion during peak loads
**Do this instead:** Staggered scheduling with configurable concurrency limits; respect rate limits; implement circuit breakers

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Data Brokers | Browser automation (Playwright) | Each broker needs custom script; handle CAPTCHAs, anti-bot |
| LLM Providers (Claude/OpenAI) | REST API via gateway abstraction | Rate limit, cache, fallback to local models |
| Local LLMs (Ollama/LM Studio) | OpenAI-compatible API via LiteLLM bridge | Lower cost, privacy, but may need translation layer |
| Email (IMAP) | Polling via node-imap or EmailEngine | Consider webhooks at scale |
| Email (SMTP) | Nodemailer for outbound notifications | Use transactional service for deliverability |
| Push Notifications | Web Push API (VAPID) | Service worker on client |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| API ↔ Services | Direct function calls | Same process in simple deployments |
| Services ↔ Workers | Job queue (BullMQ/Redis) | Always async; enables horizontal scaling |
| Workers ↔ Browser Pool | In-process pool management | Consider remote pool for scale (Browserless) |
| Services ↔ PII Vault | Encrypted storage API | Never expose raw PII to main database |
| Workers ↔ LLM Gateway | Provider abstraction | Cache aggressively; implement retries |

## Build Order Implications

Based on dependencies between components, the recommended build order:

### Phase 1: Foundation
**Build first:** Database schema, API skeleton, basic auth, encrypted vault
**Rationale:** Everything depends on data storage and authentication

### Phase 2: Core Automation
**Build second:** Browser pool, single broker script, job queue basics
**Rationale:** Proves the automation approach works before scaling

### Phase 3: Removal Engine
**Build third:** State machine, removal workflow, email monitoring
**Rationale:** Core value proposition; needs automation foundation

### Phase 4: Intelligence
**Build fourth:** LLM gateway, page analysis, adaptive form filling
**Rationale:** Enhances reliability but system works without it

### Phase 5: Multi-User & Polish
**Build fifth:** Family accounts, notifications, dashboard enhancements
**Rationale:** User experience; core functionality must work first

## Sources

**Architecture Patterns:**
- [Scaling Headless Browsers: Contexts vs Instances](https://dev.to/deepak_mishra_35863517037/scaling-headless-browsers-managing-contexts-vs-instances-1d73) (MEDIUM confidence)
- [Playwright Architecture Review 2026](https://dev.to/deepak_mishra_35863517037/playwright-vs-selenium-a-2026-architecture-review-347d) (MEDIUM confidence)
- [Playwright Official Documentation](https://playwright.dev/) (HIGH confidence)

**Job Queue Patterns:**
- [BullMQ Documentation](https://bullmq.io/) (HIGH confidence)
- [Node.js Job Queue Comparison](https://betterstack.com/community/guides/scaling-nodejs/best-nodejs-schedulers/) (MEDIUM confidence)
- [Building Job Queues with BullMQ and Redis](https://oneuptime.com/blog/post/2026-01-06-nodejs-job-queue-bullmq-redis/view) (MEDIUM confidence)

**Multi-Tenant & Security:**
- [Architecting Secure Multi-Tenant Data Isolation](https://medium.com/@justhamade/architecting-secure-multi-tenant-data-isolation-d8f36cb0d25e) (MEDIUM confidence)
- [Multi-tenant Architecture Guide 2026](https://www.future-processing.com/blog/multi-tenant-architecture/) (MEDIUM confidence)

**LLM Integration:**
- [LLM Gateway Patterns](https://dev.to/kuldeep_paul/how-an-llm-gateway-can-help-you-build-better-ai-applications-27hf) (MEDIUM confidence)
- [MCP (Model Context Protocol)](https://www.spikeapi.com/blog/mcp-ai-explained) (MEDIUM confidence)

**Email Integration:**
- [EmailEngine Self-Hosted Email API](https://emailengine.app/) (MEDIUM confidence)
- [Email Parsing Automation](https://mailparser.io/) (LOW confidence - commercial reference)

**Data Broker Removal Domain:**
- [California DROP Platform](https://calmatters.org/economy/technology/2026/01/californians-block-personal-data/) (HIGH confidence - primary source)
- [Privotron - Data Broker Opt-Out Tool](https://dev.to/mrmemory/data-broken-opt-out-of-the-data-broker-nightmare-with-privotron-and-amazon-q-developer-2omd) (MEDIUM confidence)
- [Data Broker Opt-Out Challenges](https://www.identityguard.com/news/how-to-opt-out-of-data-broker-sites) (MEDIUM confidence)

---
*Architecture research for: Data Broker Removal Automation System*
*Researched: 2026-01-27*
