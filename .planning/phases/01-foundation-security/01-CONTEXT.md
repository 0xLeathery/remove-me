# Phase 1: Foundation & Security - Context

**Gathered:** 2026-01-27
**Status:** Ready for planning

<domain>
## Phase Boundary

Authentication, encryption, and secure storage for personal information that will be used in data broker removal requests. Users can create accounts, log in, and store their personal data (names, addresses, phone numbers, emails) and identity documents securely. This phase does NOT include broker discovery, removal submission, or any removal-related features.

</domain>

<decisions>
## Implementation Decisions

### Profile Data Structure
- **Addresses:** Up to 5 addresses per user (current, previous homes, etc.)
- **Phone numbers:** Up to 3 phone numbers per user (mobile, home, work)
- **Email addresses:** Up to 3 email addresses per user (personal, work, old)
- **Address validation:** Strict validation using address verification API (USPS, Google) to ensure valid addresses

### Authentication Flow
- **Login method:** Magic link only (no passwords) — email a login link to user
- **Session duration:** 7 days before requiring re-authentication
- **Email verification:** Required — user cannot use app until email is verified
- **Multi-device:** Unlimited concurrent sessions allowed

### Profile UI/UX
- **Data entry:** Onboarding wizard after signup — guided step-by-step process
- **Data display:** Sections/cards layout — grouped cards for Names, Addresses, Phones, Emails, Documents
- **Editing:** Inline editing — click any field to edit in place
- **Confirmation:** Always confirm before saving any data changes

### Claude's Discretion
- Document handling (file types, size limits, display) — standard patterns
- Exact wizard step breakdown
- Card styling and spacing
- Error message wording
- Loading states

</decisions>

<specifics>
## Specific Ideas

No specific product references mentioned — open to standard modern patterns.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 01-foundation-security*
*Context gathered: 2026-01-27*
