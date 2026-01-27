# Phase 3: AI Analysis - Context

**Gathered:** 2026-01-27
**Status:** Ready for planning

<domain>
## Phase Boundary

AI-powered analysis of broker opt-out pages to identify form fields and propose removal approaches. The AI examines broker pages, extracts form structure, determines removal method (web form, email, document upload), and outputs a structured approach. Users configure their preferred AI provider. Approved approaches are stored for reuse.

This phase does NOT include: the review UI (Phase 4), actual submission (Phase 5), or verification (Phase 6).

</domain>

<decisions>
## Implementation Decisions

### Page Analysis Approach
- Hybrid approach: HTML scraping first, screenshot fallback if no forms detected
- Extract forms + surrounding context (labels, placeholders, explanatory text)
- Use headless browser (Playwright/Puppeteer) to handle JavaScript-rendered pages
- Fall back to screenshot + vision analysis only when HTML parsing finds zero form elements

### Provider Configuration
- Settings page UI for provider selection and API key input
- Support four providers initially: Claude (Anthropic), OpenAI (GPT-4), Google (Gemini), Local LLM (Ollama)
- No automatic fallback chain — show error if selected provider fails, user retries or switches manually
- API keys stored encrypted in database (using existing encryption system) — enables server-side analysis

### Approach Storage & Reuse
- Approaches stored per-broker in database — all users benefit from shared templates
- Admin-only approval before an approach becomes the community template
- Re-analyze automatically when broker form changes are detected
- Keep version history of approaches — useful for debugging and rollback

### Analysis Output Format
- Structured JSON field mapping (machine-readable for automation)
- Overall confidence score (single score for whole analysis, not per-field)
- AI infers removal method from page content (not just broker metadata)
- Distinguish required vs optional fields in the mapping

### Claude's Discretion
- Exact prompt engineering for each AI provider
- Form change detection mechanism
- Confidence threshold for flagging low-quality analyses
- Specific JSON schema structure for field mappings

</decisions>

<specifics>
## Specific Ideas

No specific references mentioned — open to standard approaches for LLM-powered form analysis.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 03-ai-analysis*
*Context gathered: 2026-01-27*
