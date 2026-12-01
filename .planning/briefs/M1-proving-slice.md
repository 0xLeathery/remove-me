# Brief: M1, the proving slice

Read first: `CLAUDE.md`, `.planning/PROJECT.md`, `.planning/ROADMAP.md` (target architecture and data model), `.planning/STATE.md`.

## Goal

The thinnest end-to-end path that proves the local-first architecture: start the app with no configuration, set a passphrase, create a minimal profile, prepare one letter to one Australian broker, mark it sent, see its due date, restart, unlock, and find everything intact. Nothing personal is readable in the database file.

## Working rules

- Node 24 is required. This machine's default Node is 22, so run every command as `mise exec node@24 -- <command>` (for example `mise exec node@24 -- npm test`).
- Test first: write the failing test, then the code.
- Atomic commits on the current branch (`m1-proving-slice`), one logical change each, conventional-commit subjects. **No attribution or co-author lines.** Do not push, do not touch other branches.
- Never contact a real broker or any third-party service. No network calls from the app at all.
- No personal data in logs, URLs, localStorage or sessionStorage.
- Do not import from `extras/`.
- Next 16 conventions: read `node_modules/next/dist/docs/` (for example `01-app/03-api-reference/03-file-conventions/proxy.md`) rather than relying on memory.
- Do not add dependencies beyond those named here without saying why in your report.

## Decided design (do not redesign)

### Storage: `src/lib/db/`
- `node:sqlite` (`DatabaseSync`) behind a small adapter. Module is `server-only`.
- Opened lazily on first use, never at import. Handle kept on `globalThis[Symbol.for('remove-me.db')]`.
- Data directory: `process.env.REMOVE_ME_DATA_DIR`, default `./data`. File `remove-me.db`. `PRAGMA foreign_keys = ON`, `journal_mode = DELETE`.
- Migrations: numbered TypeScript modules exporting SQL strings (so the bundler ships them), applied in order and tracked with `PRAGMA user_version`.
- Hand-written repositories, no ORM. Tables as in the roadmap's data model. Sensitive content lives only in `sealed` columns.

### Vault: `src/lib/vault/`
- Passphrase → `crypto.scrypt` (N=2^17, r=8, p=1, `maxmem` raised to fit) → 32-byte key-encryption key.
- A random 32-byte data key (DEK) is wrapped with AES-256-GCM under that key. `vault_meta` stores `kdf`, `kdf_params`, `salt`, `wrapped_dek`, `key_version`. A wrong passphrase fails the GCM check: that is the verifier. Nothing else derived from the passphrase is stored.
- Recovery key: random, at least 160 bits, shown once at setup as grouped base32. The DEK is also wrapped under a key derived from it (`recovery_wrapped_dek`). Unlock accepts either.
- Sealing: one JSON blob per row, AES-256-GCM, additional authenticated data `table:rowId:keyVersion`. Extend `src/lib/crypto/encryption.ts` with optional additional data and keep its existing tests passing. Derived and imported keys are non-extractable (fix `src/lib/crypto/key-derivation.ts:51` or retire that file if nothing uses it).
- Unlocked state on `globalThis[Symbol.for('remove-me.vault')]`: the DEK as a `CryptoKey`, a hash of the session token, last-activity time. Idle auto-lock after 15 minutes (checked lazily on each request).
- Unlock sets cookie `rm_session` (random token; HttpOnly, SameSite=Strict, Path=/, no `Secure` flag because the app is served over http on localhost). A request without the matching cookie sees a locked vault even while the key is in memory. A new unlock invalidates the previous session.
- `requireUnlocked()`: pages redirect to `/setup` when no vault exists and to `/unlock` when locked; server actions return an error. Call it in every server action and every data page. Lock clears the key and the cookie.

### Request guard: `src/proxy.ts`
- Stateless only (no vault access). Reject with 403 unless the `Host` header is `localhost`, `127.0.0.1` or `[::1]` (any port), or is listed in `REMOVE_ME_ALLOWED_HOSTS`. For methods other than GET and HEAD, if an `Origin` header is present its host must equal `Host`.

### Screens
- `/` redirects by state: no vault → `/setup`; locked → `/unlock`; unlocked → `/dashboard`.
- `/setup`: passphrase (minimum 12 characters) and confirmation; then the recovery key shown once with an "I have saved it" confirmation before continuing.
- `/unlock`: passphrase or recovery key. Generic error on failure.
- Rename the route group `src/app/(protected)` to `src/app/(app)`. Its layout calls `requireUnlocked()` and renders navigation (Dashboard, Brokers, Requests, Profile, Settings) and a Lock button.
- `/profile` (M1 minimal form, replaces the placeholder page): first name, last name, one contact email, country (default Australia) and state or territory. Stored as `profiles.jurisdiction` (for example `AU-QLD`) plus sealed name and one `identifiers` row of kind `email` with `is_contact_mailbox`.
- The existing five-step wizard and profile cards are **not** part of M1. Remove the `/onboarding` route, `src/lib/profile/*` placeholders and `src/lib/brokers/from-seed.ts`; leave the wizard, card and broker components and `seed-data.ts` in place for M2 unless they stop compiling.
- `/brokers`: lists registry brokers with name, channel, limits, `last_verified` and source link; "Prepare request" where a letter can be sent.
- `/requests/[id]`: letter preview with editable subject and body, a "Draft wording, not yet checked against the legislation" notice when the template is unverified, "Copy letter" (clipboard), and "I've sent it" (sent date, default today).
- `/dashboard`: each request with broker, state, sent date, due date, and an overdue marker derived from `due_at` at render time (never stored).
- `/settings`: "Download backup" (a consistent copy of the database file, for example via `VACUUM INTO` a temp file) and "Delete everything" (typed confirmation; closes the database, deletes the files, clears memory and the cookie, returns to `/setup`).

### Registry: `registry/` and `src/lib/registry/`
- `registry/brokers/<slug>.yaml` and `registry/rules/<regime>.yaml`, parsed with the `yaml` package and validated with zod. Loaded at startup and upserted into `brokers` (by `slug`, with a `content_hash`; never deleted).
- Add the registry directory to the standalone build with `outputFileTracingIncludes`.
- Create exactly these two broker files. The content below was read from each company's own site on 2026-12-01. **Do not add, guess or "improve" any contact detail.**

```yaml
# registry/brokers/experian-au.yaml
slug: experian-au
name: Experian Australia
domains: [experian.com.au]
category: marketing
jurisdictions: [AU]
channels:
  - type: web_form
    url: https://www.experian.com.au/data-and-marketing/consumer-opt-out
    form_fields: [Email (required), Secondary Email Address, First Name, Last Name, Mobile Phone, Address, Comments]
honours: [stop_marketing]
limits:
  - This opt-out covers marketing data only. Credit reporting information cannot be removed this way.
notes: The company's privacy policy directs opt-out requests to this online form. No privacy email address is published on its site.
verification:
  status: verified
  last_verified: 2026-12-01
  source_url: https://www.experian.com.au/data-and-marketing/consumer-opt-out
  method: Read from the company's own site by automated fetch; awaiting a human check.
```

```yaml
# registry/brokers/equifax-marketing-au.yaml
slug: equifax-marketing-au
name: Equifax Australia Marketing Services
legal_name: Equifax Australia Marketing Services Pty Limited
domains: [equifax.com.au]
category: marketing
jurisdictions: [AU]
channels:
  - type: post
    address: |
      Equifax Australia Marketing Services Pty Limited
      GPO Box 13294
      BRISBANE QLD 4001
honours: [stop_marketing, source]
limits:
  - This covers marketing data only. Credit reporting information cannot be removed this way.
notes: The privacy page also lists email addresses, but they could not be read by automated fetch and are deliberately left out until a person confirms them.
verification:
  status: verified
  last_verified: 2026-12-01
  source_url: https://www.equifax.com.au/privacy
  method: Read from the company's own site by automated fetch; awaiting a human check.
```

- Rule pack `registry/rules/au.yaml`: regime `AU`, request kinds `stop_marketing`, `source`, `access`, `correction`; `response_days: 30`; regulator "Office of the Australian Information Commissioner (OAIC)"; `templates: {stop_marketing: au-app7}`; `wording_verified: false`; notice "This is not legal advice."

### Letter template: `src/lib/requests/templates/au-app7.ts`
A pure function `(input) => { subject, body }` with snapshot tests. `id: 'au-app7'`, `version: 1`, `wordingVerified: false`. Use this wording exactly (fields in braces; include the postal address block only for the post channel; list only the identifiers the user chose, name and contact email by default):

```
Subject: Request under Australian Privacy Principle 7 (ref {ref})

{date, e.g. 1 December 2026}

Privacy Officer
{broker legal name or name}
{postal address}

Dear Privacy Officer,

I am writing about personal information you may hold about me. These details should let you find my records:

Name: {full name}
Email: {contact email}

I make the following requests under Australian Privacy Principle 7.6 in Schedule 1 to the Privacy Act 1988 (Cth):

1. Do not send me direct marketing communications.
2. Do not use or disclose my personal information for the purpose of facilitating direct marketing by other organisations. Please remove me from any marketing list, data set or audience that you sell, rent, license or otherwise supply.
3. Tell me the source of the personal information you hold about me.

Australian Privacy Principle 7.7 requires you to give effect to these requests within a reasonable period and without charge. Please confirm in writing to {contact email} once this has been done, and tell me the source of my information.

If I have not heard from you within {response_days} days of the date of this letter, I intend to complain to the Office of the Australian Information Commissioner.

Please quote reference {ref} in your reply.

Yours faithfully,
{full name}
```

- `ref` is a short unique code such as `RM-7F3K2Q`, stored in `requests.ref_token`.
- The request row snapshots recipient, subject, body and the identifier IDs disclosed in its `sealed` column, with `template_id` and version in plaintext columns. `due_at = sent_at + response_days`.
- Never describe this request as a deletion anywhere in the UI.

### Packaging
- `next.config.ts`: `output: 'standalone'`.
- `Dockerfile` (Node 24 slim, non-root user) and `compose.yaml`: volume mounted at `/data`, `REMOVE_ME_DATA_DIR=/data`, the server binds `0.0.0.0` inside the container, published as `127.0.0.1:3000:3000`.
- Docker is not installed on this machine. Add a CI job that builds the image, starts it and checks that `/setup` answers 200. Report this item as "not verified locally".
- `package.json` scripts `dev` and `start` bind `127.0.0.1`.

### End-to-end tests
- Add `@playwright/test` as a dev dependency (Chromium only), tests in `e2e/`, an `npm run e2e` script that builds, starts the app on a spare port with a temporary data directory, and runs the tests. Screenshots go to `.evidence/m1/` (git-ignored). Add an e2e job to CI.

## Runtime checklist

Every item must be exercised through the real UI in a browser (Playwright), with a screenshot or log path as evidence. Use the fake persona **Zebediah Quartermaine**, `zeb.quartermaine@example.test`, Queensland.

| ID | Check |
|---|---|
| R1 | Fresh data directory, no `.env`: `/` redirects to `/setup` |
| R2 | Setup rejects a short or mismatched passphrase; a valid one shows the recovery key once and then reaches the app |
| R3 | A data page opened in a second browser context (no cookie) while the vault is unlocked redirects to `/unlock` |
| R4 | Lock returns to `/unlock`; a wrong passphrase is rejected with a generic error; the right one unlocks |
| R5 | Unlock with the recovery key works |
| R6 | After stopping and restarting the server the vault is locked, and after unlock the data is intact |
| R7 | A request with `Host: evil.example` gets 403; a POST with a foreign `Origin` gets 403 |
| R8 | Profile saved for the persona, shown again after reload |
| R9 | `/brokers` shows both registry entries with their verification date and source link |
| R10 | Prepare request for Equifax Australia Marketing Services: the preview shows the exact template wording, the persona's details, the postal address, a reference code and the draft-wording notice |
| R11 | "Copy letter" puts the letter text on the clipboard |
| R12 | "I've sent it" → the dashboard shows the request as sent with a due date 30 days after the sent date; with a sent date 31 days in the past it shows as overdue |
| R13 | Automated test: after R8 to R12 the database file contains no occurrence of `Zebediah`, `Quartermaine` or the email address (UTF-8 and UTF-16) |
| R14 | Download backup yields a valid SQLite file; "Delete everything" returns to `/setup` and the data directory holds no database |
| R15 | Idle auto-lock: with the idle limit shortened for the test, a request after the limit redirects to `/unlock` |
| R16 | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm run e2e` all pass under Node 24 |
| R17 | Docker image builds and `/setup` answers 200 (CI only; not verifiable on this machine) |

## Done when

R1 to R16 pass with evidence, R17 is implemented and reported as unverified locally, and `.planning/STATE.md` and the README's "What exists today" table describe the new state accurately.

## Out of scope

The full wizard and address handling, more brokers, other templates, follow-ups and escalation, guided web-form mode, household profiles, passphrase change, backup restore, SMTP, AI.

## Report back

About 300 words, then one table: checklist ID | result | evidence path | file:line of the code or test that covers it. List separately anything you could not do, any deviation from this brief with the reason, and any security concern you noticed. State plainly what you did not verify.
