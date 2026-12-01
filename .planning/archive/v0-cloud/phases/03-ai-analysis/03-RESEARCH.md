# Phase 3: AI Analysis - Research

**Researched:** 2026-01-27
**Domain:** Multi-provider LLM integration for form analysis with structured output
**Confidence:** HIGH

## Summary

This phase involves building an AI-powered system to analyze broker opt-out pages, identify form fields, and propose structured removal approaches. Research focused on four key areas: (1) multi-provider LLM integration using Vercel AI SDK, (2) headless browser for JavaScript-rendered page capture, (3) structured output generation with Zod schemas, and (4) HTML parsing for form extraction.

The standard approach is to use **Vercel AI SDK** as a unified abstraction layer across all four required providers (Anthropic Claude, OpenAI GPT-4, Google Gemini, Ollama). This eliminates provider-specific code and enables seamless switching. For page capture, **Playwright** is the modern standard, supporting HTML extraction and screenshot fallback. The hybrid approach (HTML-first, screenshot-fallback) is well-supported by the ecosystem.

**Primary recommendation:** Use Vercel AI SDK with `generateText` + `Output.object` for structured form analysis output, Playwright for JavaScript-rendered page capture, and Cheerio for HTML form parsing before LLM analysis.

## Standard Stack

The established libraries/tools for this domain:

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `ai` | 6.x | Vercel AI SDK core | Unified API for all LLM providers, 20M+ monthly downloads |
| `@ai-sdk/anthropic` | latest | Claude provider | Official Vercel SDK provider for Anthropic |
| `@ai-sdk/openai` | latest | OpenAI provider | Official Vercel SDK provider for OpenAI |
| `@ai-sdk/google` | latest | Gemini provider | Official Vercel SDK provider for Google |
| `ollama-ai-provider-v2` | latest | Ollama provider | Community provider for local LLMs via Vercel AI SDK |
| `playwright` | 1.57+ | Headless browser | Cross-browser, auto-wait, superior to Puppeteer |
| `cheerio` | latest | HTML parsing | Fast jQuery-like DOM parsing for Node.js |
| `zod` | 3.x | Schema validation | Already in project, works with AI SDK structured output |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@playwright/browser-chromium` | 1.57+ | Chromium binary | Auto-installs browser, simplifies deployment |
| `zod-to-json-schema` | latest | Schema conversion | When using Google Gemini directly (not via AI SDK) |
| `crypto` (Node.js built-in) | - | Content hashing | Form change detection via SHA-256 |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Vercel AI SDK | Direct provider SDKs | More control but 4x code duplication |
| Playwright | Puppeteer | Chrome-only, no auto-wait, less maintained |
| Cheerio | jsdom | jsdom is heavier, Cheerio faster for extraction |
| ollama-ai-provider-v2 | ai-sdk-ollama | ai-sdk-ollama uses official client, slightly different API |

**Installation:**
```bash
npm install ai @ai-sdk/anthropic @ai-sdk/openai @ai-sdk/google ollama-ai-provider-v2 playwright cheerio @playwright/browser-chromium
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── lib/
│   ├── ai/
│   │   ├── providers.ts          # Provider registry and factory
│   │   ├── analyze-page.ts       # Main analysis orchestrator
│   │   ├── prompts.ts            # Prompt templates per provider
│   │   └── schemas.ts            # Zod schemas for structured output
│   ├── scraping/
│   │   ├── page-capture.ts       # Playwright page fetching
│   │   ├── html-parser.ts        # Cheerio form extraction
│   │   └── screenshot.ts         # Screenshot capture and encoding
│   └── approaches/
│       ├── types.ts              # Approach type definitions
│       ├── storage.ts            # CRUD operations
│       └── versioning.ts         # Version history management
├── app/
│   ├── api/
│   │   ├── analyze/
│   │   │   └── route.ts          # Analysis API endpoint
│   │   └── settings/
│   │       └── ai-provider/
│   │           └── route.ts      # Provider config endpoint
│   └── settings/
│       └── ai-provider/
│           └── page.tsx          # Provider settings UI
└── types/
    └── ai.ts                     # AI-related type definitions
```

### Pattern 1: Provider Registry Pattern
**What:** Centralized registry for AI provider initialization and selection
**When to use:** Multi-provider applications where user chooses provider at runtime
**Example:**
```typescript
// Source: AI SDK documentation
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { google } from '@ai-sdk/google';
import { ollama } from 'ollama-ai-provider-v2';

type ProviderType = 'anthropic' | 'openai' | 'google' | 'ollama';

const providerRegistry = {
  anthropic: (apiKey: string) => anthropic.chat('claude-sonnet-4-20250514', { apiKey }),
  openai: (apiKey: string) => openai.chat('gpt-4o', { apiKey }),
  google: (apiKey: string) => google.chat('gemini-2.5-flash', { apiKey }),
  ollama: () => ollama('llava:13b'), // No API key needed for local
} as const;

export function getModel(provider: ProviderType, apiKey?: string) {
  if (provider === 'ollama') {
    return providerRegistry.ollama();
  }
  if (!apiKey) throw new Error(`API key required for ${provider}`);
  return providerRegistry[provider](apiKey);
}
```

### Pattern 2: Structured Output with AI SDK 6
**What:** Using generateText with Output.object for type-safe structured responses
**When to use:** All LLM calls that need structured JSON output
**Example:**
```typescript
// Source: AI SDK 6 documentation
import { generateText, Output } from 'ai';
import { z } from 'zod';

const formFieldSchema = z.object({
  id: z.string().describe('HTML id or name attribute'),
  label: z.string().describe('Human-readable field label'),
  type: z.enum(['text', 'email', 'tel', 'textarea', 'select', 'checkbox', 'file', 'hidden']),
  required: z.boolean().describe('Whether field is required for submission'),
  profileMapping: z.string().optional().describe('Which user profile field maps here'),
});

const analysisSchema = z.object({
  removalMethod: z.enum(['web_form', 'email', 'document_upload', 'phone', 'mail']),
  fields: z.array(formFieldSchema),
  submitSelector: z.string().optional().describe('CSS selector for submit button'),
  confidence: z.number().min(0).max(1).describe('Overall analysis confidence'),
  notes: z.string().optional().describe('Additional context or warnings'),
});

const { output } = await generateText({
  model: getModel(userProvider, decryptedApiKey),
  output: Output.object({ schema: analysisSchema }),
  prompt: buildAnalysisPrompt(pageHtml, brokerContext),
});
```

### Pattern 3: Hybrid Page Capture (HTML-first, Screenshot-fallback)
**What:** Extract HTML first, only capture screenshot if no forms detected
**When to use:** Broker page analysis where most pages have HTML forms
**Example:**
```typescript
// Hybrid capture pattern
import { chromium } from 'playwright';
import * as cheerio from 'cheerio';

export async function capturePage(url: string) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.goto(url, { waitUntil: 'networkidle' });
  const html = await page.content();

  // Check if forms exist in HTML
  const $ = cheerio.load(html);
  const formElements = $('form, input, select, textarea').length;

  let screenshot: string | null = null;
  if (formElements === 0) {
    // Fallback to screenshot for vision analysis
    const buffer = await page.screenshot({ fullPage: true });
    screenshot = buffer.toString('base64');
  }

  await browser.close();

  return { html, screenshot, hasFormElements: formElements > 0 };
}
```

### Pattern 4: Content Hash for Change Detection
**What:** SHA-256 hash of form-relevant HTML to detect changes
**When to use:** Determining when to re-analyze a broker page
**Example:**
```typescript
import { createHash } from 'crypto';
import * as cheerio from 'cheerio';

export function computeFormHash(html: string): string {
  const $ = cheerio.load(html);

  // Extract only form-related content
  const formContent = $('form').map((_, el) => $(el).html()).get().join('');
  const inputContent = $('input, select, textarea').map((_, el) => {
    return `${$(el).attr('name')}|${$(el).attr('id')}|${$(el).attr('type')}`;
  }).get().join(';');

  const content = formContent + inputContent;
  return createHash('sha256').update(content).digest('hex');
}
```

### Anti-Patterns to Avoid
- **Direct provider SDK calls:** Don't call Anthropic, OpenAI, Google SDKs directly. Use Vercel AI SDK to maintain unified interface.
- **Storing raw API keys:** API keys must be encrypted using existing crypto module before database storage.
- **Synchronous page capture:** Always use async/await with proper cleanup (browser.close()).
- **Screenshot-first approach:** Screenshots cost more tokens. Extract HTML first, use screenshot only as fallback.
- **Global browser instance:** Launch browser per-request to avoid memory leaks in serverless context.

## Don't Hand-Roll

Problems that look simple but have existing solutions:

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Provider abstraction | Custom wrapper per provider | Vercel AI SDK | Handles auth, streaming, retries, type safety |
| Structured JSON from LLM | JSON.parse with string matching | AI SDK Output.object | Constrained decoding, schema validation built-in |
| JavaScript-rendered HTML | fetch() with DOMParser | Playwright | SPAs render nothing without JS execution |
| HTML form parsing | Regex on HTML strings | Cheerio | DOM-aware parsing, CSS selector support |
| API key encryption | Custom encryption | Existing crypto module | Already implemented with AES-256-GCM |
| Zod to JSON Schema | Manual schema writing | zod-to-json-schema | Maintains type safety, auto-conversion |

**Key insight:** The AI/LLM ecosystem has matured significantly. Vercel AI SDK eliminates 80% of provider-specific code. Don't replicate what it already does.

## Common Pitfalls

### Pitfall 1: Serverless Playwright Memory Limits
**What goes wrong:** Playwright/Chromium crashes or times out on Vercel serverless
**Why it happens:** Chromium requires 200-500MB RAM; Vercel serverless has strict limits
**How to avoid:**
- Run on traditional Node.js server, not edge functions
- Use `maxDuration: 60` in route config for longer timeout
- Launch browser fresh per request, close immediately after
- Consider browser-as-a-service (Browserless, BrowserCat) for high volume
**Warning signs:** "FATAL ERROR: CALL_AND_RETRY_LAST Allocation failed" in logs

### Pitfall 2: LLM Rate Limits and Costs
**What goes wrong:** 429 errors or unexpectedly high bills
**Why it happens:** Each analysis can use 2000-10000 tokens; users trigger multiple analyses
**How to avoid:**
- Implement per-user rate limiting (e.g., 10 analyses/hour)
- Cache analysis results aggressively
- Show estimated cost before analysis
- Use cheaper models (GPT-4o-mini, Claude Haiku) for initial parsing
**Warning signs:** API errors with "rate_limit" or billing alerts

### Pitfall 3: Stale Structured Output Patterns
**What goes wrong:** Using deprecated generateObject instead of generateText with Output
**Why it happens:** Many tutorials still show old pattern
**How to avoid:** Use AI SDK 6 pattern: `generateText({ output: Output.object({ schema }) })`
**Warning signs:** Deprecation warnings in console

### Pitfall 4: Vision Token Cost Explosion
**What goes wrong:** Screenshot analysis costs 10x more than expected
**Why it happens:** High-resolution screenshots can cost 700+ tokens per image
**How to avoid:**
- Use HTML parsing first; screenshot only as fallback
- When using screenshots, resize to max 1024px width
- Use OpenAI `detail: 'low'` option (85 tokens fixed)
**Warning signs:** Token usage 5-10x higher for screenshot-based analyses

### Pitfall 5: Encrypted API Key Retrieval Failures
**What goes wrong:** Decryption fails silently or throws cryptic errors
**Why it happens:** User ID mismatch or corrupted encryption salt
**How to avoid:**
- Validate user session before decryption attempt
- Clear error messages: "API key not configured" vs "decryption failed"
- Server-side only decryption (never expose keys to client)
**Warning signs:** "OperationError" from Web Crypto API

### Pitfall 6: Form Change Detection False Positives
**What goes wrong:** Re-analyzing pages that haven't meaningfully changed
**Why it happens:** Dynamic content (timestamps, CSRF tokens) changes hash
**How to avoid:**
- Hash only form structure, not dynamic values
- Exclude hidden fields with dynamic values
- Compare field count + field names, not full HTML
**Warning signs:** Same broker triggering re-analysis daily

## Code Examples

Verified patterns from official sources:

### Provider Initialization with API Key Decryption
```typescript
// Source: Vercel AI SDK + existing crypto module
import { anthropic, createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOllama } from 'ollama-ai-provider-v2';
import { decrypt } from '@/lib/crypto/encryption';
import { deriveKey } from '@/lib/crypto/key-derivation';

export async function createProvider(
  provider: string,
  encryptedApiKey: { ciphertext: string; iv: string } | null,
  userId: string,
  salt: string
) {
  // Ollama doesn't need API key
  if (provider === 'ollama') {
    return createOllama({ baseURL: 'http://localhost:11434' });
  }

  if (!encryptedApiKey) {
    throw new Error(`API key not configured for ${provider}`);
  }

  const key = await deriveKey(userId, salt);
  const apiKey = await decrypt(encryptedApiKey, key);

  switch (provider) {
    case 'anthropic':
      return createAnthropic({ apiKey });
    case 'openai':
      return createOpenAI({ apiKey });
    case 'google':
      return createGoogleGenerativeAI({ apiKey });
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}
```

### Complete Analysis Flow
```typescript
// Source: AI SDK 6 documentation + Playwright docs
import { generateText, Output } from 'ai';
import { chromium } from 'playwright';
import * as cheerio from 'cheerio';
import { z } from 'zod';

const RemovalApproachSchema = z.object({
  method: z.enum(['web_form', 'email', 'document_upload', 'phone', 'mail']),
  fields: z.array(z.object({
    htmlId: z.string(),
    htmlName: z.string(),
    label: z.string(),
    inputType: z.string(),
    required: z.boolean(),
    profileField: z.enum([
      'firstName', 'lastName', 'email', 'phone', 'address',
      'city', 'state', 'zip', 'dateOfBirth', 'other'
    ]).optional(),
  })),
  submitAction: z.object({
    type: z.enum(['button_click', 'form_submit', 'email_send']),
    selector: z.string().optional(),
    emailAddress: z.string().optional(),
  }),
  confidence: z.number().min(0).max(1),
  notes: z.string().optional(),
});

export async function analyzeBrokerPage(
  url: string,
  model: ReturnType<typeof createAnthropic>
) {
  // 1. Capture page with Playwright
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    const html = await page.content();

    // 2. Extract forms with Cheerio
    const $ = cheerio.load(html);
    const formContext = extractFormContext($);

    // 3. Decide: HTML or screenshot
    let analysisInput: string;
    if (formContext.fieldCount > 0) {
      analysisInput = formContext.cleanedHtml;
    } else {
      const screenshot = await page.screenshot({
        fullPage: true,
        type: 'jpeg',
        quality: 80,
      });
      analysisInput = `[SCREENSHOT_BASE64:${screenshot.toString('base64')}]`;
    }

    // 4. LLM Analysis with structured output
    const { output } = await generateText({
      model: model.chat('claude-sonnet-4-20250514'),
      output: Output.object({ schema: RemovalApproachSchema }),
      messages: [
        {
          role: 'system',
          content: `You are analyzing a data broker opt-out page.
Extract the removal method, form fields, and submission mechanism.
Map each field to the appropriate user profile field when possible.
Be conservative with confidence scores.`
        },
        {
          role: 'user',
          content: `Analyze this opt-out page and extract the removal approach:\n\n${analysisInput}`
        }
      ],
    });

    return output;
  } finally {
    await browser.close();
  }
}

function extractFormContext($: cheerio.CheerioAPI) {
  const forms = $('form');
  const inputs = $('input, select, textarea');

  // Extract relevant HTML only
  let cleanedHtml = '';
  forms.each((_, form) => {
    cleanedHtml += $.html(form);
  });

  // If no forms, get inputs with surrounding context
  if (forms.length === 0) {
    inputs.each((_, input) => {
      const parent = $(input).parent();
      cleanedHtml += $.html(parent);
    });
  }

  return {
    fieldCount: inputs.length,
    cleanedHtml: cleanedHtml.slice(0, 50000), // Limit token usage
  };
}
```

### Settings Page API Route for Provider Config
```typescript
// Source: Next.js App Router + existing patterns
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { encrypt } from '@/lib/crypto/encryption';
import { deriveKey } from '@/lib/crypto/key-derivation';
import { z } from 'zod';

const ProviderConfigSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'google', 'ollama']),
  apiKey: z.string().optional(), // Optional for Ollama
});

export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();
  const { provider, apiKey } = ProviderConfigSchema.parse(body);

  // Get user's encryption salt
  const { data: profile } = await supabase
    .from('profiles')
    .select('encryption_salt')
    .eq('id', user.id)
    .single();

  if (!profile?.encryption_salt) {
    return NextResponse.json({ error: 'Profile not initialized' }, { status: 400 });
  }

  let encryptedKey = null;
  if (apiKey && provider !== 'ollama') {
    const key = await deriveKey(user.id, profile.encryption_salt);
    encryptedKey = await encrypt(apiKey, key);
  }

  // Upsert AI settings
  const { error } = await supabase
    .from('ai_settings')
    .upsert({
      user_id: user.id,
      provider,
      encrypted_api_key: encryptedKey?.ciphertext ?? null,
      api_key_iv: encryptedKey?.iv ?? null,
      updated_at: new Date().toISOString(),
    });

  if (error) {
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| generateObject() | generateText() with Output.object | AI SDK 6 (2025) | Unified API, deprecated old functions |
| Provider-specific SDKs | Vercel AI SDK unified | 2024-2025 | Single API for all providers |
| Puppeteer | Playwright | 2023+ | Cross-browser, better auto-wait |
| JSON mode prompting | Structured outputs (constrained decoding) | Nov 2025 | Guaranteed schema compliance |
| Single-provider apps | Multi-provider with user choice | 2025+ | User flexibility, vendor independence |

**Deprecated/outdated:**
- `generateObject()` and `streamObject()`: Use `generateText()`/`streamText()` with `output` property
- Direct Anthropic/OpenAI SDK calls: Use AI SDK providers for consistency
- `@ai-sdk/anthropic` with beta headers: Structured outputs now generally available

## Open Questions

Things that couldn't be fully resolved:

1. **Ollama Vision Model Availability**
   - What we know: Ollama supports LLaVA and Llama 3.2 Vision models
   - What's unclear: Exact model names and whether all have function calling for structured output
   - Recommendation: Test with `llava:13b` first; fall back to text-only if vision fails

2. **Serverless Playwright Deployment on Vercel**
   - What we know: Edge functions don't support Playwright; traditional serverless has memory limits
   - What's unclear: Exact memory/timeout limits for Playwright in Vercel serverless functions
   - Recommendation: Use `maxDuration: 60` in route config; monitor memory usage; have fallback to external service

3. **Approach Version History Storage**
   - What we know: Need to track versions for debugging and rollback
   - What's unclear: Optimal storage strategy (separate table vs JSON array in approach row)
   - Recommendation: Use separate `approach_versions` table for clean querying

## Sources

### Primary (HIGH confidence)
- [Vercel AI SDK 6 Documentation](https://ai-sdk.dev/docs/introduction) - Core patterns, generateText, Output.object
- [AI SDK Providers](https://ai-sdk.dev/providers/ai-sdk-providers) - Provider initialization
- [Anthropic Structured Outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) - Constrained decoding
- [Playwright Library Docs](https://playwright.dev/docs/library) - Browser automation
- [Playwright Screenshots](https://playwright.dev/docs/screenshots) - Screenshot API

### Secondary (MEDIUM confidence)
- [Google Gemini Structured Output](https://ai.google.dev/gemini-api/docs/structured-output) - Zod integration
- [LLM Scraper GitHub](https://github.com/mishushakov/llm-scraper) - Playwright + AI SDK pattern
- [OpenAI Vision Guide](https://platform.openai.com/docs/guides/vision) - Image token costs

### Tertiary (LOW confidence)
- WebSearch results for Ollama vision models - needs validation
- WebSearch results for serverless Playwright limits - needs testing

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Verified via official AI SDK and Playwright documentation
- Architecture: HIGH - Patterns from official examples and production projects
- Pitfalls: MEDIUM - Mix of documented issues and community reports

**Research date:** 2026-01-27
**Valid until:** 2026-02-27 (AI SDK ecosystem moves fast)
