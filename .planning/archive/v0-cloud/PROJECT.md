# DataBrokerRemover

## What This Is

A web application that automates the process of removing personal information from data brokers. Users provide their personal details, the app discovers data brokers, analyzes their removal processes using AI, and submits opt-out requests on the user's behalf. Built for personal and family use, with architecture clean enough to potentially productize later.

## Core Value

Automated, verified removal of personal information from data brokers — reducing spam calls and protecting privacy without paying for subscription services.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] User can input and securely store personal information (name, emails, phone numbers)
- [ ] User can upload identity documents for brokers that require verification
- [ ] App maintains a database of known data brokers seeded from curated lists
- [ ] App can discover new data brokers through web search
- [ ] AI analyzes broker removal pages and proposes removal approach
- [ ] User reviews and approves removal approach before submission
- [ ] App submits removal requests (web forms, emails, document uploads)
- [ ] App connects to email to parse removal confirmation messages
- [ ] App periodically re-checks broker sites to verify data is actually removed
- [ ] App notifies user when removals are confirmed
- [ ] Multiple family members can use the app with their own profiles
- [ ] Approved removal approaches are saved for reuse

### Out of Scope

- Mobile native app — web-first, mobile can come later
- Real-time browser extension — separate concern from core removal flow
- Automatic payment for paid removal services — manual review only
- Legal/GDPR request generation — focus on broker opt-out mechanisms first

## Context

**Problem space:** Data brokers collect and sell personal information, leading to spam calls and privacy erosion. Existing removal services charge $100-200/year subscriptions. The removal processes are intentionally tedious — different for every broker — to discourage opt-outs.

**Approach:** Use AI to understand each broker's removal process, but keep human in the loop for approval before any submission. Build a library of verified removal approaches over time.

**Verification strategy:** Two-pronged confirmation — parse email confirmations AND re-check broker sites to verify data is actually gone.

**Future potential:** If this works well for personal use, could become a product. Architecture should support this without over-engineering v1.

## Constraints

- **AI Provider**: Must be configurable (Claude, OpenAI, local LLMs) — users may prefer local for privacy
- **Hosting**: Must work self-hosted or cloud-deployed
- **Security**: Handling sensitive personal data and identity documents requires careful security design
- **Browser automation**: Need headless browser for form submission and site checking

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Hybrid AI + human approval | Balance automation with control over personal data | — Pending |
| Configurable AI provider | Privacy-conscious users may want local LLMs | — Pending |
| Email parsing + site re-checking | Dual verification ensures actual removal, not just acknowledgment | — Pending |
| Web app over CLI | Dashboard needed to manage multiple brokers and family members | — Pending |

---
*Last updated: 2025-01-27 after initialization*
