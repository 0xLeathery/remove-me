# Brief: M2, Australia complete

Read first: `CLAUDE.md`, `.planning/PROJECT.md`, `.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/reviews/M1-findings.md`, and the M1 brief's "Working rules" (they apply unchanged: Node 24 through `mise exec node@24 --`, test-first, atomic commits with no attribution lines, stage only what you mean to commit, no pushing, no network calls from the app, fake persona only, never contact a real broker or any third-party site).

## Goal

An Australian can put in their real details, see the brokers that apply to them, and prepare any of the three requests Australian law supports (stop marketing and name the source; access; correction) by email, post or the broker's own web form, choosing exactly which of their details each request discloses.

Scope change from the roadmap: letters and rule packs for other regimes (GDPR/UK, CCPA, generic) are **out** of M2. A minimal guided web-form flow is **in**, because most Australian brokers take requests only through a form.

## Part A: profile, hardening (first implementer)

### A1. Full profile on the vault
- Data: `profiles.sealed` holds first, middle and last name and former names; `identifiers` rows of kind `email`, `phone`, `address` (and `former_name` if that is how M1 modelled it; keep one model). One email is the contact mailbox. Limits: 5 addresses, 3 phones, 3 emails, 5 former names.
- Address shape: line 1, line 2, locality, region, postcode, country (ISO 3166-1 alpha-2), label (home, work, previous, other). For `AU`: region is one of NSW, VIC, QLD, SA, WA, TAS, NT, ACT and the postcode is four digits. For other countries: region and postcode are free text (postcode at most 12 characters), both optional. Country names come from `Intl.DisplayNames` over a static code list.
- Phones: stored in E.164, parsed and validated with `libphonenumber-js` (the only new dependency allowed in Part A), default country taken from the profile's country.
- Jurisdiction stays an explicit country plus state or territory (as in M1), stored as `AU-QLD`.
- First run: when no profile exists, the app sends the user to `/onboarding`: the existing wizard components (`src/components/forms/wizard/*`, `src/stores/wizard-store.ts`) ported to the new shapes and saved through one server action in one transaction. Steps: name and former names; country and state; addresses; phones; emails (choose the contact mailbox); review. The wizard stays memory-only; warn before leaving the page with unsaved entries.
- `/profile`: the existing cards (`src/components/profile/*`) edit each section through server actions. Replace the M1 minimal form. An M1 profile (name plus one email) must still load.
- Remove the four `console.error` calls in the cards. No personal data in any log.
- Delete what is now dead: `src/lib/validation/schemas.ts` rules that no longer apply, US-only state lists, unused legacy types.

### A2. Hardening batch (from `M1-findings.md`, items tagged M2)
Fix each with a test:
1. Request guard: reject non-GET/HEAD requests whose `Sec-Fetch-Site` is `cross-site`; compare the Origin scheme as well as host; accept allowed-hosts entries written with a port; warn at startup about entries that can never match.
2. Response headers on every page: `Content-Security-Policy` with `frame-ancestors 'none'` (and the tightest script policy Next 16 supports without breaking the app; read the docs), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; turn off `X-Powered-By`.
3. Idle lock: an unref'd timer drops the key at the limit even with no further request.
4. Delete-everything clears the key before removing files. The database file is created with mode 0600 from the start.
5. Refuse to start when the data directory would sit inside `.next/standalone`.
6. Passphrase: measure length the same way at setup and unlock; reject a passphrase that is only whitespace; record the normalisation form in `vault_meta.kdf_params` (existing vaults without it are treated as NFKC).
7. Setup: if the page is reloaded at the recovery-key step, the screen says the key was not saved and offers "Delete this vault and start again" (only while the vault holds no profile).
8. `VaultWatch`: on a failed or slow status answer, hide the content and retry (up to three times over about ten seconds) before leaving; break the `/dashboard` ↔ `/unlock` cycle when only the status route is unreachable (show an error instead); hide portals and toasts as well as the page wrapper. Typing in the letter editor counts as activity (a lightweight authenticated ping, at most once a minute while typing), and the editor warns before the page is left with unsaved edits.
9. Profile save: two concurrent first saves cannot create two profiles. `ROLLBACK` failures do not hide the original error. A missing `registry/` directory is an error, not an empty registry.
10. Tests that were missing: each server action called with no session; delete-everything with a wrong confirmation; the failed-status path.
11. `/healthz`: unauthenticated, behind the Host guard, reveals nothing about the vault; returns 200 only if the data directory is writable, `node:sqlite` can open a database, and the registry loads. The Docker CI job checks it instead of `/setup`.

## Part B: requests and registry (second implementer)

### B1. Registry
- Schema additions: `identifiers_needed` (subset of name, email, phone, address, date_of_birth; optional), `expected_days` (optional), and structured web-form fields: `form_fields: [{label, value, required}]` where `value` is one of `first_name`, `last_name`, `full_name`, `email`, `phone`, `address`, `none`.
- Verification is a discriminated union: `verified` requires `last_verified`, `source_url` and `method`; `unverified` requires `origin` (free text saying where the entry came from) and forbids email channels being offered for sending.
- `npm run registry:check` validates every file (schema, slug equals file name, no duplicate slugs or domains) and runs in the CI `check` job.
- `/brokers` shows verified brokers whose jurisdictions include the profile's regime. Unverified entries are hidden behind a "Show unverified entries (N)" control, listed read-only with a warning, and can never be prepared.
- One-off script `scripts/convert-seeds.mjs`: turn the 59 entries of `src/lib/brokers/seed-data.ts` into `registry/brokers/us-<slug>.yaml`, `jurisdictions: [US]`, `status: unverified`, `origin: "Imported from the project's original seed list (January 2026). Never checked against the company's site."` Commit the output, then delete `seed-data.ts`, `src/lib/brokers/types.ts`, `src/lib/validation/broker-schemas.ts` and any legacy broker component nothing uses.
- Update `registry/brokers/experian-au.yaml` to the structured form fields, with exactly this content and nothing else changed: Email → `email`, required; Secondary Email Address → `none`; First Name → `first_name`; Last Name → `last_name`; Mobile Phone → `phone`; Address → `address`; Comments → `none`.
- **Do not add or alter any broker's contact details.** New Australian entries are being source-checked separately and will be added as data files after you finish.

### B2. Request kinds and letters
- Kinds offered: `stop_marketing` (the existing `au-app7`, which also asks for the source), `access` (`au-app12`), `correction` (`au-app13`). A kind is offered for a broker only if the broker's `honours` lists it. Update `registry/rules/au.yaml` templates accordingly.
- Both new templates are pure functions with snapshot tests, `version: 1`, `wordingVerified: true` (checked on 2026-12-01 against the OAIC's published text of APP 12 and APP 13). Same header, identifier block, reference line and sign-off as `au-app7`. Use this wording exactly for the middle section.

`au-app12`, subject `Request for access to my personal information under Australian Privacy Principle 12 (ref {ref})`:
```
Under Australian Privacy Principle 12.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request access to all of the personal information you hold about me, including any marketing segments, scores or inferences linked to me.

Please give me access by sending a copy to {contact email}. This is the manner of access I am requesting under Australian Privacy Principle 12.4.

Australian Privacy Principle 12.4 requires you to respond within a reasonable period. Under Australian Privacy Principle 12.8, any charge for giving access must not be excessive and must not apply to the making of this request. If you intend to charge, please tell me the amount before you go ahead. If you refuse access to any of the information, please give me your reasons in writing.

If I have not heard from you within {response_days} days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.
```

`au-app13`, subject `Request to correct my personal information under Australian Privacy Principle 13 (ref {ref})`:
```
Under Australian Privacy Principle 13.1 in Schedule 1 to the Privacy Act 1988 (Cth), I request that you correct the following personal information you hold about me, which is inaccurate, out of date, incomplete, irrelevant or misleading:

{what is wrong and what it should say, entered by the user}

Under Australian Privacy Principle 13.2, I also request that you notify any other organisation to which you have disclosed this information of the correction.

Australian Privacy Principle 13.5 requires you to respond within a reasonable period and not to charge me for making this request or for correcting the information. If you refuse, Australian Privacy Principle 13.3 requires you to give me written notice of your reasons and of how I can complain.

If I have not heard from you within {response_days} days of the date of this letter, I will make a formal complaint to you and, if it is not resolved, to the Office of the Australian Information Commissioner.
```

### B3. Preparing a request
- "Prepare request" opens a short form: the kind; the channel when the broker offers more than one of email and post; the identifiers to disclose as checkboxes (name and contact email ticked and required; each address, phone, other email and former name unticked by default; show the broker's `identifiers_needed` as a hint); for a correction, the text of what is wrong.
- An open draft for the same broker and kind is reopened instead of creating another. A draft can be discarded (the row and its events are removed; only drafts).
- The stored request records the identifier IDs disclosed. The wording notice follows the template version stored on the request, and is replaced by "You have changed the wording" when the body differs from what the template produced.
- Sent date: not in the future (one day's tolerance stays) and not more than a year in the past. A body that is empty or only whitespace cannot be saved or sent.
- "Today" comes from the browser's local date, sent with the form, so a container in UTC does not date letters a day early; the server refuses a date more than one day from its own.
- Recipient details are read from the registry in memory, not from the copy in the `brokers` table.

### B4. Sending conveniences (email channel)
- "Copy letter" stays the baseline.
- "Open in mail app": a `mailto:` link with recipient, subject and body, offered only when the encoded link is at most 1,800 characters; otherwise the button is disabled with a line saying to use Copy or the file.
- "Download .eml": built in the browser from the current subject and body (To, Subject, `X-Unsent: 1`, plain text UTF-8), so nothing personal goes into a URL.

### B5. Guided web form
- For a broker whose channel is a web form: "Prepare request" creates a `web_form` request for `stop_marketing`. Its page shows the link to the broker's form (new tab, `noreferrer noopener`), then each form field from the registry with the user's matching value and a Copy button (fields mapped to `none` are listed without a value), then "I've submitted it" with a date, which records it as sent with the usual due date.
- The page states plainly that the app does not submit anything.

## Runtime checklist

Exercise each through the real UI in Playwright with screenshots or logs in `.evidence/m2/`. Persona: Zebediah Quartermaine, formerly Zebediah Ashgrove, `zeb.quartermaine@example.test` (contact) and `zq.old@example.test`, mobile 0491 570 156, 12 Banksia Street, Paddington QLD 4064.

| ID | Check | Part |
|---|---|---|
| A-R1 | New vault → `/onboarding`; the wizard accepts the persona's Australian address and mobile, rejects a five-digit Australian postcode and an invalid mobile, and saves | A |
| A-R2 | `/profile` shows every section; edit an address and add a former name; both survive a restart and unlock | A |
| A-R3 | A New Zealand address with a free-text region saves; the mobile is stored as `+61491570156` | A |
| A-R4 | Database scan: none of the persona's names, emails, phone digits or street appear in the file (UTF-8, UTF-16) | A |
| A-R5 | Response headers present on a page; a cross-site POST is refused; `/healthz` answers 200 and says nothing about the vault | A |
| A-R6 | With the status route failing, an unlocked tab keeps its unsaved letter edit and shows an error instead of leaving; typing for longer than a short idle limit does not lock the vault | A |
| A-R7 | Reloading at the recovery-key step shows the "not saved" screen and its restart option | A |
| B-R1 | `/brokers` lists only verified Australian entries; the unverified control reveals the US entries read-only | B |
| B-R2 | Access request to Equifax by email with only name and email ticked: exact `au-app12` wording, no address in the letter | B |
| B-R3 | Correction request with an address ticked: the correction text and the address appear; the request records which identifiers were disclosed | B |
| B-R4 | Reopening "Prepare request" for the same broker and kind returns the same draft; discarding it removes it | B |
| B-R5 | "Open in mail app" carries recipient, subject and body for a short letter and is disabled for a long one; the `.eml` file opens as a draft with the right headers | B |
| B-R6 | Experian guided form: link, each field with the persona's value and Copy, "I've submitted it" → sent with a due date | B |
| B-R7 | Editing the body replaces the wording notice with the changed-wording notice | B |
| B-R8 | `npm run registry:check` passes; a deliberately broken file makes it fail | B |
| ALL | `npm run typecheck`, `lint`, `test`, `build`, `e2e` pass under Node 24; all M1 e2e checks still pass (updated where this brief changes behaviour) | A, B |

## Done when

Every checklist item passes with evidence, and `.planning/STATE.md` and the README's "What exists today" table describe the new state accurately.

## Out of scope

Other regimes' letters; follow-up and escalation letters; logging replies; household profiles; passphrase change; backup restore; SMTP; AI; any new broker contact details.

## Report back

About 300 words, then one table: checklist ID | result | evidence path | file:line of the code or test that covers it. List separately every deviation from this brief with its reason, anything you did not verify, and any security or privacy concern you noticed.
