# Phase 4: User Review - Context

**Gathered:** 2026-01-28
**Status:** Ready for planning

<domain>
## Phase Boundary

Approval workflow for AI-proposed removal requests. Users can review what the AI plans to submit before it happens, approve/reject/skip individual requests, and batch approve multiple requests. This phase does NOT include the actual submission (Phase 5) or verification (Phase 6).

</domain>

<decisions>
## Implementation Decisions

### Default Behavior
- **Auto-submit by default** — high confidence approaches submitted without user review
- Review is **opt-in via settings** — users who want oversight can enable it
- Auto-approve threshold: 90% confidence (Claude's discretion on exact value)

### Review Presentation (when review enabled)
- **Summary + expand** — show broker name, method type, field count; click to expand full detail
- **Submission preview on demand** — button to see exactly what data will be sent
- **Confidence shown as percentage** — display actual % (e.g., "87% confident")
- **Broker link in expanded view** — link to actual removal page available when expanded

### Approval Actions (when review enabled)
- **One-click approve** — no confirmation dialog for individual approvals
- **One-click "Approve All"** — batch approve everything pending
- Low confidence items can still be quick-approved (user's choice, no forced review)

### Rejected/Skipped Handling
- **Both are temporary** — rejected and skipped can both be revisited later
- Reject hides longer than skip, but neither is permanent
- **Re-analyze button** — user can trigger fresh AI analysis for any item
- **No reason required** — just skip/reject without explanation
- **Separate "Skipped" tab** — skipped items appear in dedicated section

### Queue Organization (when review enabled)
- **Default sort: confidence high to low** — easy wins at top
- Filtering: Claude's discretion on implementation

### Claude's Discretion
- Exact auto-approve confidence threshold (around 90%)
- Queue filtering implementation
- UI layout and styling
- How long "reject" hides items vs "skip"
- Settings UI for enabling review mode

</decisions>

<specifics>
## Specific Ideas

- User wants minimal friction — "input data, hit go, app does its thing"
- Review is for power users who want oversight, not the default experience
- Trust the AI by default

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 04-user-review*
*Context gathered: 2026-01-28*
