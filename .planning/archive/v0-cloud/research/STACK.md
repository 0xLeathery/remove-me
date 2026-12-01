# Stack Research: Data Broker Removal Automation

**Domain:** Privacy automation / data broker removal web application
**Researched:** 2026-01-27
**Confidence:** HIGH (verified via official sources and existing implementations)

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Next.js | 16.1 | Full-stack framework | Industry standard for React apps in 2026. Turbopack now default bundler, React 19.2 support, stable Server Components. Proven in production by existing data broker tool (visible-cx/databroker_remover). App Router provides server actions for secure API handling. |
| React | 19.2 | UI library | Latest stable via Next.js 16. View Transitions, useEffectEvent, stable React Compiler for automatic memoization. |
| TypeScript | 5.7+ | Type safety | Required for Prisma 7's improved type generation, AI SDK typing, and overall codebase safety. |
| PostgreSQL | 16+ | Primary database | Multi-user support with MVCC concurrency (readers don't block writers). Built-in encryption support, row-level security. SQLite rejected: single-writer limitation unsuitable for multi-user app with concurrent removal requests. |
| Prisma ORM | 7.2 | Database access | Rust-free architecture (3x faster queries, 90% smaller bundles). Mapped enums now supported. New Prisma Studio included. 98% fewer types to evaluate vs older versions. Better edge/serverless performance than Drizzle for this use case due to mature migration tooling. |
| Redis | 7.4+ | Job queue backend | Required for BullMQ. Handles job persistence, scheduling, and pub/sub for real-time updates. |

### Browser Automation

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Playwright | 1.58 | Browser automation | Microsoft-backed, multi-browser support (Chromium, Firefox, WebKit). Auto-wait functionality critical for unreliable data broker sites. Built-in parallel execution. Better bot detection evasion than Puppeteer via browser context isolation. Puppeteer rejected: Chromium-only, no native parallel execution, less active development. |

### AI Integration

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Vercel AI SDK | 6.x | LLM abstraction | 20M+ monthly downloads, unified provider API. Switch between Claude/OpenAI/local models with single line change. Built-in streaming, agents (ToolLoopAgent), tool execution approval. Full MCP (Model Context Protocol) support. |
| @ai-sdk/anthropic | latest | Claude provider | Direct Claude integration via AI SDK. |
| @ai-sdk/openai | latest | OpenAI provider | GPT-4o and other models via AI SDK. |

### Background Jobs & Scheduling

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| BullMQ | 5.66 | Job queue | Production-proven (Microsoft, Vendure use it). Cron expressions for periodic re-checking. Job persistence in Redis survives app restarts. Priority queues for urgent removal requests. Retries with backoff for failed submissions. Bull rejected: maintenance mode, BullMQ is the modern successor. |
| Bull Board | latest | Queue monitoring | Visual dashboard for job status, retry failed jobs manually. |

### Email Integration

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| ImapFlow | latest | IMAP client | Modern Promise/async-await API. TypeScript definitions included. OAuth2 support for Gmail/Outlook. IDLE support for efficient new email detection without polling. Battle-tested as EmailEngine foundation. node-imap rejected: older API, callback-based, 6x fewer downloads. |
| mailparser | latest | Email parsing | Parse RFC 822 emails into structured objects. Handles multipart messages, extracts confirmation links. |
| Nodemailer | latest | SMTP sending | For sending verification emails if needed. |

### Authentication & Security

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| Auth.js (NextAuth) | 5.x | Authentication | Native Next.js integration. Database adapter support (@auth/prisma-adapter). JWT and database session strategies. Multi-provider support (OAuth, credentials). Schema customizable for tenant/family member fields. |
| Node.js crypto | built-in | Encryption | AES-256-GCM for encrypting stored personal data and identity documents. No external dependency needed. GCM provides encryption + authentication. |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| zod | 3.x | Schema validation | Validate all user input, AI responses, form data. Required for type-safe API routes. |
| react-hook-form | 7.x | Form handling | Complex multi-step forms for personal information entry. Works with zod. |
| @tanstack/react-query | 5.x | Data fetching | Client-side caching, background refetching for removal status updates. |
| date-fns | 3.x | Date handling | Scheduling logic, expiration tracking, timezone handling. |
| winston | 3.x | Logging | Structured logging for debugging automation runs. |
| sharp | latest | Image processing | Resize/compress identity document uploads before secure storage. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| pnpm | Package manager | Faster, efficient disk space. Used by visible-cx/databroker_remover. |
| Turbopack | Bundler | Now default in Next.js 16. 700ms faster cold starts vs Webpack. |
| ESLint + Prettier | Linting/formatting | Standard tooling. |
| Vitest | Unit testing | Fast, Vite-native, better than Jest for modern projects. |
| Playwright Test | E2E testing | Use same Playwright for both automation and testing. |
| Docker | Containerization | PostgreSQL and Redis in development. Production deployment. |

## Installation

```bash
# Core framework
pnpm add next@16 react@19 react-dom@19

# Database
pnpm add prisma@7 @prisma/client@7

# AI
pnpm add ai @ai-sdk/anthropic @ai-sdk/openai

# Browser automation
pnpm add playwright

# Jobs
pnpm add bullmq bull-board

# Email
pnpm add imapflow mailparser nodemailer

# Auth
pnpm add next-auth@5 @auth/prisma-adapter

# Utilities
pnpm add zod react-hook-form @tanstack/react-query date-fns sharp

# Dev dependencies
pnpm add -D typescript @types/node @types/react vitest eslint prettier
```

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Next.js | Remix | If you need more predictable server behavior and dislike Vercel ecosystem. Remix better for form-heavy apps, but Next.js 16 Server Actions close the gap. |
| Next.js | SvelteKit | If bundle size is critical concern (50% smaller). Smaller ecosystem means more custom work. |
| Prisma | Drizzle ORM | If deploying to serverless with cold start concerns. Drizzle is lighter (7.4kb vs Prisma's larger footprint). Consider for edge functions. |
| PostgreSQL | SQLite + Turso | For simpler deployments without separate DB server. Not recommended due to write contention with multiple family members. |
| BullMQ | Agenda | If MongoDB is already in stack. BullMQ + Redis is more common pattern for Node.js. |
| Auth.js | Better Auth | If you want simpler setup with less configuration. Auth.js has larger community. |
| Playwright | Puppeteer | If only targeting Chrome and need slightly faster execution. Playwright's multi-browser support more valuable for data broker site compatibility. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| Bull (legacy) | Maintenance mode only, no new features | BullMQ |
| node-imap | Callback-based, outdated, less active | ImapFlow |
| Puppeteer | Single-browser focus, no native parallelism | Playwright |
| Selenium | Heavy, slower, Java-centric tooling | Playwright |
| crypto-js | External dependency, Node.js crypto is sufficient | Built-in crypto module |
| Mongoose | MongoDB not needed, PostgreSQL better for relational data | Prisma |
| Express.js | Next.js API routes/Server Actions sufficient | Next.js built-in |
| Firebase Auth | Vendor lock-in, overkill for this use case | Auth.js |
| Drizzle (for this project) | Migration tooling less mature than Prisma for complex schema evolution | Prisma 7 |

## Stack Patterns by Variant

**If self-hosted (single user/family):**
- Same stack, but consider SQLite + Turso if concurrent writes are minimal
- Redis can run in same Docker Compose as app
- Simpler: skip Bull Board monitoring

**If multi-tenant SaaS:**
- Add Stripe for billing
- Add row-level security in PostgreSQL
- Consider Redis cluster for job queue scaling
- Add PostHog/Plausible for analytics

**If prioritizing local/offline AI:**
- Add Ollama integration via AI SDK
- Consider @ai-sdk/openai-compatible for local model inference
- Larger compute requirements for server

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| Next.js 16 | React 19.2 | App Router requires React 19+ |
| Prisma 7 | PostgreSQL 13-16 | v7 requires explicit env loading |
| Auth.js 5 | @auth/prisma-adapter 2.x | New adapter scope (@auth/ not @next-auth/) |
| BullMQ 5.x | Redis 6.2+ | Redis 7.x recommended for best performance |
| Playwright 1.58 | Node.js 18+ | Node 22 recommended |
| AI SDK 6 | Next.js 14+ | Full compatibility with Next.js 16 |

## Existing Implementations Reference

Two open source data broker removal tools validate this stack:

**1. visible-cx/databroker_remover**
- Stack: Next.js 16, React 19, TypeScript, Tailwind, AWS SES/DynamoDB
- Approach: Email-based removal requests
- Validates: Next.js + TypeScript + Server Actions pattern

**2. AnalogJ/JustVanish**
- Stack: Go, YAML configs, email templating
- Approach: Mail merge for automated requests
- Note: Still in development, no actual email sending yet

**3. Privotron (Python)**
- Stack: Python, Playwright
- Approach: Browser automation for opt-out forms
- Validates: Playwright for data broker form automation

## Sources

- [Next.js 16 Blog Post](https://nextjs.org/blog/next-16) - HIGH confidence
- [Prisma 7.0 Announcement](https://www.prisma.io/blog/announcing-prisma-orm-7-0-0) - HIGH confidence
- [Playwright v1.58 Releases](https://github.com/microsoft/playwright/releases) - HIGH confidence
- [AI SDK 6 Vercel Blog](https://vercel.com/blog/ai-sdk-6) - HIGH confidence
- [BullMQ Documentation](https://docs.bullmq.io/) - HIGH confidence
- [ImapFlow GitHub](https://github.com/postalsys/imapflow) - HIGH confidence
- [Auth.js v5 Migration Guide](https://authjs.dev/getting-started/migrating-to-v5) - HIGH confidence
- [PostgreSQL vs SQLite Comparison](https://www.datacamp.com/blog/sqlite-vs-postgresql-detailed-comparison) - MEDIUM confidence
- [Drizzle vs Prisma Comparison](https://betterstack.com/community/guides/scaling-nodejs/drizzle-vs-prisma/) - MEDIUM confidence
- [visible-cx/databroker_remover](https://github.com/visible-cx/databroker_remover) - HIGH confidence (working implementation)
- [AnalogJ/justvanish](https://github.com/AnalogJ/justvanish) - MEDIUM confidence (in development)

---
*Stack research for: Data Broker Removal Automation*
*Researched: 2026-01-27*
