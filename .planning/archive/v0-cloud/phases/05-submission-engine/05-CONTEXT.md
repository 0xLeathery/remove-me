# Phase 5: Submission Engine - Context

**Gathered:** 2026-01-28
**Status:** Ready for planning

<domain>
## Phase Boundary

Automated submission of approved removal requests via browser automation, email, or document upload. Handles multi-step workflows, CAPTCHA solving, and retry logic. Verification of removal success is a separate phase.

</domain>

<decisions>
## Implementation Decisions

### Submission Flow
- Process multiple approved requests in parallel (3-5 concurrent submissions)
- Submissions run server-side — user can close browser, submissions continue
- Show live progress with real-time updates per broker (submitting → success/failed)
- Cancel button stops all remaining submissions (already-sent submissions complete)

### Error Handling
- Retry with exponential backoff: 1min → 5min → 15min → 1hr
- Maximum 3 retry attempts before marking as failed
- CAPTCHA handling via third-party solver service (2captcha or similar)
- When form structure changes, trigger automatic AI re-analysis and retry

### Rate Limiting
- Short delay (5-15 seconds) between submissions to same broker
- No global daily submission limit
- Per-broker backoff when rate-limited: pause that broker for 1hr, continue others
- Submissions run anytime (24/7), no business hours restriction

### Email Submissions
- App sends emails on behalf of user from app domain (noreply@app.com)
- Standard template, no user customization
- Reply-to set to app email address (enables tracking), forwarded to user
- Document attachments: prompt user to confirm which document before attaching

### Claude's Discretion
- Exact parallel concurrency number (3-5 range)
- Specific exponential backoff intervals
- CAPTCHA solver service selection
- Email template wording and format
- Retry timing jitter to avoid patterns

</decisions>

<specifics>
## Specific Ideas

No specific requirements — open to standard approaches

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 05-submission-engine*
*Context gathered: 2026-01-28*
