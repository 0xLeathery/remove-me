---
phase: 03-ai-analysis
plan: 05
subsystem: ai-analysis-core
tags: [ai, zod, structured-output, prompts, orchestrator]

dependency-graph:
  requires: ["03-02", "03-03"]
  provides: ["schemas", "prompts", "analyzeBrokerPage"]
  affects: ["04-submission", "06-tracking"]

tech-stack:
  added: []
  patterns:
    - "AI SDK generateObject with Zod schema for structured output"
    - "Hybrid HTML/screenshot analysis approach"
    - "Multimodal image content for vision models"

key-files:
  created:
    - src/lib/ai/schemas.ts
    - src/lib/ai/prompts.ts
    - src/lib/ai/analyze-page.ts
  modified: []

decisions:
  - id: "03-05-001"
    choice: "generateObject instead of Output.object"
    rationale: "AI SDK's generateObject() with schema parameter is the correct API for structured output"

metrics:
  duration: 3 min
  completed: 2026-01-27
---

# Phase 3 Plan 5: AI Analysis Core Summary

**One-liner:** Zod schemas, prompts, and orchestrator for LLM-powered broker page analysis with hybrid HTML/screenshot approach.

## What Was Built

### 1. Structured Output Schemas (schemas.ts)

Zod schemas that define the LLM output format:

- **ProfileFieldSchema**: Enum of mappable user profile fields (firstName, lastName, email, phone, address, etc.)
- **FieldMappingSchema**: Form field metadata (htmlId, htmlName, label, inputType, required, profileField)
- **SubmitActionSchema**: How to submit (button_click, form_submit, email_send)
- **RemovalMethodSchema**: Opt-out method types (web_form, email, document_upload, phone, mail)
- **RemovalApproachSchema**: Main output with fields array, confidence score, and flags (requiresLogin, requiresDocument, multiStep)
- **AnalysisResultSchema**: Full result with metadata (pageTitle, analyzedUrl, analysisMethod, formHash)

### 2. Analysis Prompts (prompts.ts)

Prompt templates guiding LLM behavior:

- **SYSTEM_PROMPT**: Establishes analysis context, field mapping guidelines, confidence scoring rules (0.9-1.0 clear, 0.7-0.9 ambiguous, etc.)
- **buildAnalysisPrompt()**: Constructs user prompt with broker context and page content
- **buildReanalysisPrompt()**: For re-analyzing when forms change

### 3. Analysis Orchestrator (analyze-page.ts)

Main function that coordinates the analysis flow:

```typescript
export async function analyzeBrokerPage(options: AnalyzePageOptions): Promise<AnalyzePageResult>
```

Process:
1. Verify AI provider is configured via checkProviderConfig()
2. Capture page HTML with Playwright (capturePage)
3. Extract form context with Cheerio (extractFormContext)
4. Fall back to screenshot if no forms found
5. Send to LLM with generateObject() for structured output
6. Return typed AnalysisResult or error with code

## Key Implementation Details

### Hybrid Analysis Approach

- **HTML-first**: Cheaper, more accurate when forms exist
- **Screenshot fallback**: For JavaScript-heavy or canvas-based forms
- Form hash only computed for HTML mode (used for change detection)

### Multimodal Image Format

For screenshot analysis, images are passed as:
```typescript
{
  type: 'image',
  image: 'data:image/jpeg;base64,<base64-data>'
}
```

### Error Codes

| Code | Meaning |
|------|---------|
| NOT_CONFIGURED | AI provider env vars missing |
| CAPTURE_FAILED | Playwright page capture failed |
| NO_FORM_FOUND | No forms and screenshot failed |
| PROVIDER_ERROR | AI provider init failed |
| ANALYSIS_FAILED | LLM returned error |

### Integration Points

- **From 03-02**: capturePage, extractFormContext, computeFormHash
- **From 03-03**: getModel, checkProviderConfig
- **AI SDK**: generateObject with Zod schema

## Commits

| Hash | Description |
|------|-------------|
| a88b208 | feat(03-05): add Zod schemas for AI analysis structured output |
| 13b34ca | feat(03-05): add analysis prompt templates |
| 84665ac | feat(03-05): add page analysis orchestrator |

## Deviations from Plan

### Adaptation to Architecture

**1. Simplified provider interface**
- **Plan specified:** Complex signature with encrypted API keys and user-level settings
- **Implemented:** Simple interface using app-level env vars (AI_PROVIDER, ANTHROPIC_API_KEY, etc.)
- **Reason:** Architecture was refactored in 03-03 to use app-level API keys (commit 67816ff)
- **Files:** src/lib/ai/analyze-page.ts

**2. generateObject instead of Output.object**
- **Plan specified:** `generateText` with `Output.object` pattern
- **Implemented:** `generateObject` with `schema` parameter
- **Reason:** `generateObject` is the correct AI SDK API for structured output (Output.object doesn't exist)
- **Files:** src/lib/ai/analyze-page.ts

## Next Phase Readiness

Ready for Phase 4 (Submission) which will use:
- `analyzeBrokerPage()` to get RemovalApproach
- Field mappings to auto-fill forms
- Submit action to automate submission

No blockers identified.
