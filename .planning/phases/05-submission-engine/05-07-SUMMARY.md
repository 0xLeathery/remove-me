---
phase: 05-submission-engine
plan: 07
type: summary
completed: 2026-01-28
duration: 6 min
subsystem: submission-engine
tags: [inngest, document-upload, retry, playwright, supabase-admin]

dependency-graph:
  requires: [05-01, 05-02, 05-03, 05-04, 05-05]
  provides: [document-upload-handler, server-side-document-retrieval, admin-client]
  affects: [submission-flow, document-verification]

tech-stack:
  added: []
  patterns:
    - Admin client for server-side Supabase access
    - Base64 encoding for Inngest step serialization
    - Server-side document decryption

key-files:
  created:
    - src/lib/supabase/admin.ts
    - src/lib/documents/server.ts
    - src/inngest/functions/submit-document.ts
  modified:
    - src/inngest/functions/submit-web-form.ts
    - src/inngest/functions/submit-email.ts
    - src/app/api/inngest/route.ts

decisions:
  - decision: Service role client for Inngest functions
    rationale: Cookie-based auth not available in background jobs
    pattern: createAdminClient() function
  - decision: Base64 encode documents between Inngest steps
    rationale: ArrayBuffer not serializable through Inngest step boundaries
    pattern: Buffer.from(arrayBuffer).toString('base64')
  - decision: Inngest Cloud handles exponential backoff
    rationale: SDK v3.x retries config is just a number (0-20), backoff is server-side
    pattern: retries: 3 with comment documenting default exponential backoff

metrics:
  tasks_completed: 2
  tasks_total: 2
  files_created: 3
  files_modified: 3
  lines_added: ~530
---

# Phase 5 Plan 7: Gap Closure - Document Upload & Exponential Backoff

Server-side document retrieval with admin client; document upload Inngest handler; retry semantics documented across all submission functions.

## What Was Built

### Task 1: Supabase Admin Client and Server-side Document Retrieval

**Created `src/lib/supabase/admin.ts`:**
- `createAdminClient()` function using service role key
- Bypasses RLS for background job use (Inngest functions)
- Singleton pattern for client reuse
- Clear JSDoc warning about RLS bypass

**Created `src/lib/documents/server.ts`:**
- `downloadDocumentServer(documentId, userId)` for server-side decryption
- `downloadDocumentsServer()` batch helper
- Uses admin client instead of cookie-based auth
- Same decryption logic as client-side download.ts
- Returns ArrayBuffer for upload compatibility

### Task 2: Document Upload Handler and Exponential Backoff

**Created `src/inngest/functions/submit-document.ts` (297 lines):**
- Handles `document_upload` submission method
- Steps: load-data, update-status, download-documents, upload-to-broker, update-status
- Downloads/decrypts documents using server-side retrieval
- Base64 encodes documents for Inngest step serialization
- Uses Playwright to navigate and upload files to broker forms
- Supports text, checkbox, select, and file input types
- Human-like delays between field interactions
- Success detection via page content indicators

**Updated all submission functions:**
- Added comment documenting Inngest Cloud's default exponential backoff
- `retries: 3` maintained (SDK v3.x backoff is server-side, not configurable in code)

**Updated Inngest route:**
- Imported and registered `submitDocument`
- Now serves 4 functions: batchSubmissions, submitWebForm, submitEmail, submitDocument

## Verification Results

All success criteria met:

| Criterion | Status |
|-----------|--------|
| submit-document.ts exists with 80+ lines | PASS (297 lines) |
| Handles document_upload method | PASS |
| All functions have retries configured | PASS |
| Inngest route serves 4 functions | PASS |
| TypeScript compiles | PASS |
| Gap 1 (document upload) closed | PASS |
| Gap 2 (exponential backoff) closed | PASS |

## Technical Notes

### Inngest v3.x Retry Configuration

The plan specified adding `backoff: { type: 'exponential', ... }` but this property does not exist in Inngest SDK v3.x. Investigation of `node_modules/inngest/components/InngestFunction.d.ts` showed:
- `retries` is a number (0-20), not an object
- Exponential backoff is handled server-side by Inngest Cloud
- Default behavior is already exponential backoff

Resolution: Documented the default behavior via comments instead of invalid config.

### ArrayBuffer Serialization

Inngest step results are JSON serialized. ArrayBuffer becomes a plain object with metadata, losing actual byte data. Resolution: Base64 encode before returning from step, decode when using.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Removed invalid backoff configuration**
- **Found during:** Task 2 implementation
- **Issue:** `backoff` property does not exist in Inngest SDK v3.x Options type
- **Fix:** Removed invalid property, added comments explaining default exponential backoff behavior
- **Files modified:** All 3 submission function files
- **Commits:** 65c2bfe

**2. [Rule 3 - Blocking] Fixed ArrayBuffer serialization**
- **Found during:** Task 2 TypeScript compilation
- **Issue:** ArrayBuffer not serializable through Inngest step boundaries
- **Fix:** Base64 encode documents between steps
- **Files modified:** src/inngest/functions/submit-document.ts
- **Commit:** 65c2bfe

## Commits

| Hash | Type | Description |
|------|------|-------------|
| 6e66c84 | feat | Add admin client and server-side document retrieval |
| 65c2bfe | feat | Add document upload Inngest function with retry support |

## Next Phase Readiness

Phase 5 (Submission Engine) is now complete with all gaps closed:
- Web form submissions with CAPTCHA handling
- Email submissions via Resend
- Document upload submissions with Playwright
- All methods support retries with exponential backoff
- Progress tracking and batch APIs available

Ready to proceed to Phase 6.
