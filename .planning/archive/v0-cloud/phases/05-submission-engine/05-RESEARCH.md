# Phase 5: Submission Engine - Research

**Researched:** 2026-01-28
**Domain:** Browser automation, email sending, background job processing, CAPTCHA solving
**Confidence:** HIGH

## Summary

Phase 5 implements the automated submission of approved removal requests through three channels: web form automation (Playwright), email sending (Resend), and document upload. The phase requires robust background job processing for server-side execution that survives user browser closure, real-time progress updates via Supabase Realtime, and intelligent retry logic with exponential backoff.

The existing codebase already uses Playwright for page capture, which provides a solid foundation. The key additions are: (1) Inngest for durable background job orchestration with built-in retry, concurrency control, and flow management; (2) Resend for transactional email with attachment support; (3) 2captcha for third-party CAPTCHA solving; and (4) Supabase Realtime for live progress updates.

**Primary recommendation:** Use Inngest for background job orchestration with Supabase Realtime for progress updates, extending existing Playwright patterns for form submission.

## Standard Stack

The established libraries/tools for this domain:

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| inngest | ^3.x | Background job orchestration | Durable workflows, built-in retry, concurrency control, serverless-compatible |
| resend | ^4.x | Transactional email sending | Modern API, TypeScript-native, React email templates, attachment support |
| @2captcha/captcha-solver | ^1.x | CAPTCHA solving service | Official SDK, supports reCAPTCHA v2/v3, Turnstile, hCaptcha |
| playwright | ^1.58.0 | Browser automation (existing) | Already in use, robust form automation APIs |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| exponential-backoff | ^3.x | Retry delay calculation | Custom retry scenarios outside Inngest |
| @supabase/realtime-js | (via supabase-js) | Real-time progress updates | Already included in @supabase/supabase-js |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Inngest | Trigger.dev | Similar features but Inngest has better Next.js integration and docs |
| Inngest | BullMQ + Redis | More infrastructure to manage, no built-in durability |
| Resend | Nodemailer + SMTP | More complex setup, less reliable delivery |
| 2captcha | Anti-Captcha | Similar pricing, 2captcha has better TypeScript SDK |

**Installation:**
```bash
npm install inngest resend @2captcha/captcha-solver exponential-backoff
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── inngest/
│   ├── client.ts            # Inngest client configuration
│   └── functions/
│       ├── submit-web-form.ts
│       ├── submit-email.ts
│       ├── submit-document.ts
│       └── batch-submissions.ts
├── lib/
│   ├── submission/
│   │   ├── types.ts         # Submission status types
│   │   ├── form-filler.ts   # Playwright form automation
│   │   ├── email-sender.ts  # Resend email wrapper
│   │   ├── captcha-solver.ts # 2captcha integration
│   │   └── progress.ts      # Real-time progress updates
│   └── email/
│       └── templates/
│           └── removal-request.tsx  # React Email template
├── app/
│   └── api/
│       ├── inngest/
│       │   └── route.ts     # Inngest webhook endpoint
│       └── submissions/
│           ├── start/route.ts    # Trigger batch submission
│           └── cancel/route.ts   # Cancel pending submissions
└── types/
    └── submission.ts
```

### Pattern 1: Inngest Event-Driven Submissions
**What:** Use Inngest events to trigger and orchestrate submissions
**When to use:** All submission processing
**Example:**
```typescript
// Source: Inngest Next.js Quick Start docs
// src/inngest/client.ts
import { Inngest } from "inngest";

export const inngest = new Inngest({
  id: "remove-me-app",
  // Enable event batching for efficient processing
});

// Define event types
export type SubmissionEvents = {
  "submission/batch.started": {
    data: {
      userId: string;
      approachIds: string[];
    };
  };
  "submission/single.requested": {
    data: {
      userId: string;
      approachId: string;
      brokerId: string;
      method: "web_form" | "email" | "document_upload";
    };
  };
  "submission/single.completed": {
    data: {
      submissionId: string;
      status: "success" | "failed" | "requires_retry";
    };
  };
};
```

### Pattern 2: Step-Based Submission with Automatic Retry
**What:** Break submission into retriable steps
**When to use:** Web form and document upload submissions
**Example:**
```typescript
// Source: Inngest docs - steps-workflows
// src/inngest/functions/submit-web-form.ts
export const submitWebForm = inngest.createFunction(
  {
    id: "submit-web-form",
    retries: 3,
    concurrency: {
      limit: 4,  // 3-5 concurrent as per decisions
      key: "event.data.userId", // Per-user limit
    },
    // Per-broker throttle to respect rate limits
    throttle: {
      limit: 1,
      period: "10s",
      key: "event.data.brokerId",
    },
  },
  { event: "submission/single.requested" },
  async ({ event, step }) => {
    const { approachId, brokerId } = event.data;

    // Step 1: Load approach and profile data
    const data = await step.run("load-data", async () => {
      return loadSubmissionData(approachId);
    });

    // Step 2: Navigate and fill form
    const formResult = await step.run("fill-form", async () => {
      return fillAndSubmitForm(data);
    });

    // Step 3: Handle CAPTCHA if present
    if (formResult.hasCaptcha) {
      const captchaSolution = await step.run("solve-captcha", async () => {
        return solveCaptcha(formResult.captchaData);
      });

      await step.run("submit-with-captcha", async () => {
        return submitWithCaptcha(formResult, captchaSolution);
      });
    }

    // Step 4: Update status
    await step.run("update-status", async () => {
      return updateSubmissionStatus(approachId, "submitted");
    });

    return { success: true };
  }
);
```

### Pattern 3: Supabase Realtime for Progress Updates
**What:** Use database changes to push progress to connected clients
**When to use:** Live submission progress display
**Example:**
```typescript
// Source: Supabase Realtime with Next.js docs
// src/lib/submission/progress.ts
import { createClient } from "@/lib/supabase/server";

export async function updateSubmissionProgress(
  submissionId: string,
  status: SubmissionStatus,
  message?: string
) {
  const supabase = await createClient();

  // This update triggers Realtime subscriptions
  await supabase
    .from("submissions")
    .update({
      status,
      status_message: message,
      updated_at: new Date().toISOString(),
    })
    .eq("id", submissionId);
}

// Client-side subscription (React component)
// src/components/submission-progress.tsx
"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function useSubmissionProgress(submissionIds: string[]) {
  const [progress, setProgress] = useState<Map<string, SubmissionStatus>>(new Map());

  useEffect(() => {
    const supabase = createClient();

    const subscription = supabase
      .channel("submissions-progress")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "submissions",
          filter: `id=in.(${submissionIds.join(",")})`,
        },
        (payload) => {
          setProgress((prev) => {
            const next = new Map(prev);
            next.set(payload.new.id, payload.new.status);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(subscription);
    };
  }, [submissionIds]);

  return progress;
}
```

### Anti-Patterns to Avoid
- **Global browser instance:** Never share a Playwright browser across requests in serverless. Launch fresh per submission (already established in Phase 3).
- **Synchronous submission:** Never block the API response waiting for submission completion. Always use background jobs.
- **Polling for progress:** Avoid client polling; use Supabase Realtime subscriptions instead.
- **Storing CAPTCHA solutions:** Never persist CAPTCHA tokens; they expire quickly and are single-use.

## Don't Hand-Roll

Problems that look simple but have existing solutions:

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Retry with backoff | Custom setTimeout loops | Inngest built-in retries | Handles failures across process restarts, persistent state |
| Job queuing | Database polling loop | Inngest | Durable execution, concurrency control, flow management |
| CAPTCHA solving | Manual solving UI | 2captcha API | 24/7 availability, handles all CAPTCHA types |
| Email deliverability | Raw SMTP/Nodemailer | Resend | Better deliverability, tracking, attachment handling |
| Real-time updates | WebSocket server | Supabase Realtime | Already integrated, no additional infrastructure |
| Exponential backoff math | Manual delay calculation | exponential-backoff library | Handles jitter, cap, and edge cases correctly |

**Key insight:** Durable execution is hard. Browser automation is stateful and failure-prone. Using Inngest's step-based execution means each step is checkpointed and can be retried independently, which is critical when dealing with flaky form submissions.

## Common Pitfalls

### Pitfall 1: Browser Timeout in Serverless
**What goes wrong:** Playwright browser launch times out or gets killed mid-submission
**Why it happens:** Serverless functions have short timeouts (10-60 seconds on Vercel)
**How to avoid:**
- Use Inngest which can run for up to 2 hours per function
- Break long submissions into separate steps
- Configure Inngest timeouts explicitly: `timeouts: { start: "5m", finish: "10m" }`
**Warning signs:** Submissions fail with "context destroyed" or "target closed" errors

### Pitfall 2: Bot Detection
**What goes wrong:** Brokers detect automation and block submissions
**Why it happens:** Default Playwright fingerprints are detectable
**How to avoid:**
- Use realistic user agents (already done in page-capture.ts)
- Add random delays between actions: 100-500ms
- Use `locator.fill()` for natural input behavior
- Consider playwright-extra with stealth plugin for problematic brokers
**Warning signs:** Immediate blocks, CAPTCHAs on every submission, 403 responses

### Pitfall 3: Form Structure Changes
**What goes wrong:** AI-analyzed selectors no longer match the page
**Why it happens:** Brokers update their opt-out forms
**How to avoid:**
- Check form_hash before submission
- If hash differs, trigger re-analysis before proceeding
- Store the re-analyzed approach for next time
**Warning signs:** "Element not found" errors, submissions that silently fail

### Pitfall 4: Email Deliverability
**What goes wrong:** Removal request emails land in spam or get rejected
**Why it happens:** Improper SPF/DKIM, flagged domain, poor reputation
**How to avoid:**
- Verify sending domain in Resend dashboard
- Set proper SPF and DKIM DNS records
- Use consistent "from" address (noreply@app.com)
- Include plain text version alongside HTML
**Warning signs:** High bounce rates, no broker responses

### Pitfall 5: CAPTCHA Solver Rate Limits
**What goes wrong:** 2captcha returns errors or very slow responses
**Why it happens:** Hitting API rate limits or low balance
**How to avoid:**
- Implement polling interval of 5-10 seconds (not faster)
- Handle "ERROR_NO_SLOT_AVAILABLE" with backoff
- Monitor account balance, alert when low
- Cache solver instance per submission, don't create new per CAPTCHA
**Warning signs:** CAPTCHAs taking 2+ minutes, ERROR_ZERO_BALANCE

### Pitfall 6: Realtime Subscription Memory Leaks
**What goes wrong:** Browser slows down over time
**Why it happens:** Subscriptions not cleaned up on unmount
**How to avoid:**
- Always return cleanup function from useEffect
- Call `supabase.removeChannel(subscription)` on unmount
- Limit subscription scope with filters
**Warning signs:** Growing memory usage, duplicate events

## Code Examples

Verified patterns from official sources:

### Playwright Form Filling
```typescript
// Source: Playwright Actions docs (playwright.dev/docs/input)
import { chromium, type Page } from "playwright";

interface FormField {
  selector: string;
  value: string;
  type: "text" | "select" | "checkbox" | "file";
}

async function fillForm(page: Page, fields: FormField[]) {
  for (const field of fields) {
    const locator = page.locator(field.selector);

    // Wait for element to be ready
    await locator.waitFor({ state: "visible", timeout: 5000 });

    // Add human-like delay
    await page.waitForTimeout(100 + Math.random() * 400);

    switch (field.type) {
      case "text":
        await locator.fill(field.value);
        break;
      case "select":
        await locator.selectOption(field.value);
        break;
      case "checkbox":
        await locator.setChecked(field.value === "true");
        break;
      case "file":
        // Upload from buffer (for encrypted documents)
        await locator.setInputFiles({
          name: "document.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from(field.value, "base64"),
        });
        break;
    }
  }
}

async function submitForm(page: Page, submitSelector: string) {
  // Click and wait for navigation
  await Promise.all([
    page.waitForURL("**/*", { timeout: 30000 }),
    page.locator(submitSelector).click(),
  ]);

  return page.url();
}
```

### Resend Email with Attachment
```typescript
// Source: Resend API Reference docs
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

interface RemovalEmailParams {
  brokerEmail: string;
  userName: string;
  userEmail: string;
  documentBuffer?: Buffer;
  documentName?: string;
}

async function sendRemovalEmail(params: RemovalEmailParams) {
  const attachments = params.documentBuffer
    ? [{
        filename: params.documentName || "identity_document.pdf",
        content: params.documentBuffer,
      }]
    : undefined;

  const { data, error } = await resend.emails.send({
    from: "Remove Me <noreply@removeapp.com>",
    to: [params.brokerEmail],
    replyTo: ["replies@removeapp.com"], // App email for tracking
    subject: "Data Removal Request - Personal Information Opt-Out",
    html: `
      <p>To Whom It May Concern,</p>
      <p>I am writing to request the removal of my personal information
      from your database pursuant to applicable privacy laws.</p>
      <p><strong>Name:</strong> ${params.userName}<br/>
      <strong>Email:</strong> ${params.userEmail}</p>
      <p>Please confirm removal within 30 days.</p>
      <p>Sincerely,<br/>${params.userName}</p>
    `,
    text: `Data Removal Request\n\nName: ${params.userName}\nEmail: ${params.userEmail}\n\nPlease remove my personal information from your database.`,
    attachments,
  });

  if (error) {
    throw new Error(`Email send failed: ${error.message}`);
  }

  return data;
}
```

### 2captcha CAPTCHA Solving
```typescript
// Source: 2captcha-javascript GitHub
import TwoCaptcha from "@2captcha/captcha-solver";

const solver = new TwoCaptcha.Solver(process.env.CAPTCHA_API_KEY);

interface CaptchaData {
  type: "recaptcha_v2" | "recaptcha_v3" | "turnstile" | "image";
  siteKey?: string;
  pageUrl: string;
  imageBase64?: string;
}

async function solveCaptcha(data: CaptchaData): Promise<string> {
  switch (data.type) {
    case "recaptcha_v2":
      const v2Result = await solver.recaptcha({
        pageurl: data.pageUrl,
        googlekey: data.siteKey!,
      });
      return v2Result.data;

    case "recaptcha_v3":
      const v3Result = await solver.recaptcha({
        pageurl: data.pageUrl,
        googlekey: data.siteKey!,
        version: "v3",
        min_score: "0.5",
        action: "submit",
      });
      return v3Result.data;

    case "turnstile":
      const turnstileResult = await solver.cloudflareTurnstile({
        pageurl: data.pageUrl,
        sitekey: data.siteKey!,
      });
      return turnstileResult.data;

    case "image":
      const imageResult = await solver.imageCaptcha({
        body: data.imageBase64!,
      });
      return imageResult.data;

    default:
      throw new Error(`Unsupported CAPTCHA type: ${data.type}`);
  }
}
```

### Inngest API Route Setup
```typescript
// Source: Inngest Next.js Quick Start docs
// src/app/api/inngest/route.ts
import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { submitWebForm } from "@/inngest/functions/submit-web-form";
import { submitEmail } from "@/inngest/functions/submit-email";
import { batchSubmissions } from "@/inngest/functions/batch-submissions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    submitWebForm,
    submitEmail,
    batchSubmissions,
  ],
});
```

### Exponential Backoff Configuration
```typescript
// Source: exponential-backoff npm, AWS best practices
import { backOff } from "exponential-backoff";

// Per decisions: 1min -> 5min -> 15min -> 1hr, max 3 retries
const backoffOptions = {
  numOfAttempts: 3,
  startingDelay: 60000,      // 1 minute
  timeMultiple: 3,            // Roughly matches 1 -> 5 -> 15 pattern
  maxDelay: 3600000,          // 1 hour cap
  jitter: "full" as const,    // Add randomness to avoid thundering herd
};

async function submitWithRetry<T>(
  operation: () => Promise<T>
): Promise<T> {
  return backOff(operation, backoffOptions);
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| BullMQ/Redis queues | Inngest durable functions | 2024 | No Redis to manage, built-in durability |
| Puppeteer | Playwright | 2022-2023 | Better API, cross-browser, already in codebase |
| Nodemailer | Resend | 2023-2024 | Better deliverability, simpler API |
| Manual CAPTCHA solving | 2captcha/Anti-Captcha | Ongoing | 24/7 automated solving |
| Polling for status | Supabase Realtime | Already in stack | True real-time, no polling overhead |

**Deprecated/outdated:**
- `page.waitForNavigation()`: Deprecated in Playwright, use `page.waitForURL()` instead
- Puppeteer Stealth: Use playwright-extra with stealth plugin if needed
- AWS SES for transactional: Resend is simpler and has better DX

## Open Questions

Things that couldn't be fully resolved:

1. **Inngest Free Tier Limits**
   - What we know: 100K executions/month on free tier
   - What's unclear: How this scales with concurrent submissions and steps
   - Recommendation: Start with free tier, monitor usage, upgrade if needed

2. **Stealth Plugin Necessity**
   - What we know: Some brokers have aggressive bot detection
   - What's unclear: Which specific brokers need it
   - Recommendation: Start without stealth, add playwright-extra only for failing brokers

3. **CAPTCHA Solver Cost**
   - What we know: 2captcha charges ~$2.99/1000 reCAPTCHA v2
   - What's unclear: How many submissions will have CAPTCHAs
   - Recommendation: Monitor CAPTCHA frequency, budget accordingly

## Sources

### Primary (HIGH confidence)
- [Playwright Actions docs](https://playwright.dev/docs/input) - Form filling, file uploads
- [Inngest Next.js Quick Start](https://www.inngest.com/docs/getting-started/nextjs-quick-start) - Setup and functions
- [Inngest createFunction reference](https://www.inngest.com/docs/reference/functions/create) - Configuration options
- [Inngest Concurrency docs](https://www.inngest.com/docs/guides/concurrency) - Key-based limits
- [Resend Send Email API](https://resend.com/docs/api-reference/emails/send-email) - Attachments, reply-to
- [2captcha JavaScript SDK](https://github.com/2captcha/2captcha-javascript) - CAPTCHA solving
- [Supabase Realtime with Next.js](https://supabase.com/docs/guides/realtime/realtime-with-nextjs) - Real-time updates

### Secondary (MEDIUM confidence)
- [BrowserStack Playwright Best Practices](https://www.browserstack.com/guide/playwright-best-practices) - Form automation
- [Inngest Background Jobs Blog](https://www.inngest.com/blog/background-jobs-realtime-nextjs) - Real-time pattern
- [exponential-backoff npm](https://www.npmjs.com/package/exponential-backoff) - Retry utility

### Tertiary (LOW confidence)
- Bot detection evasion techniques (community sources, may change)
- Specific broker CAPTCHA patterns (varies by broker)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Official docs consulted for all libraries
- Architecture: HIGH - Patterns from official Inngest and Supabase docs
- Pitfalls: MEDIUM - Mix of documented issues and community knowledge

**Research date:** 2026-01-28
**Valid until:** 2026-02-28 (30 days - stable libraries, may need updates for Inngest SDK changes)
