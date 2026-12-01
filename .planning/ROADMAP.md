# Roadmap

Each milestone ends with something a real person can do. One milestone at a time. See `PROJECT.md` for the decisions behind this.

- [x] **M0** Cut, baseline, honesty
- [x] **M1** The proving slice
- [x] **M2** Australia complete
- [x] **M3** Tracking, follow-ups, escalation
- [ ] **M3b** Other countries
- [x] **M3c** Household and upkeep
- [ ] **M4** Ready for strangers
- [ ] **M5** Opt-in extras

## Target architecture

| Concern | Target |
|---|---|
| Storage | One SQLite file in a data directory. Built-in `node:sqlite` behind a thin adapter, hand-written repositories, numbered `.sql` migrations keyed on `PRAGMA user_version`. Fallback `better-sqlite3`, decided by the M1 spike |
| Identity | No accounts. A vault passphrase unlocks the install; several household profiles inside it |
| Encryption | Passphrase → scrypt (`node:crypto`) → key that wraps a random data key. KDF name and parameters stored in `vault_meta`. Printable recovery key. One sealed JSON blob per row (AES-256-GCM), bound to its table and row ID |
| Unlocked key | Server memory only: a `globalThis` singleton in a `server-only` module. Idle auto-lock. `requireUnlocked()` in every server action and data page. Database opened lazily, never at import |
| Network | Host binds 127.0.0.1. Unlock sets an HttpOnly SameSite=Strict session cookie. `src/proxy.ts` allow-lists Host and Origin only |
| Jobs | None. "Overdue" is derived from `due_at` on page load, never stored |
| Brokers | `registry/brokers/<slug>.yaml`, schema-validated, tagged by jurisdiction, with `last_verified` and `source_url` |
| Legal rules | `registry/rules/<regime>.yaml`: request kinds, response days, follow-up days, regulator, template IDs |
| Sending | Copy to clipboard is the baseline; "open in mail app" (length-guarded) and `.eml` download are conveniences; then "I've sent it" |
| Web forms | Guided checklist with copy buttons; the user submits |

## Data model

| Table | Key columns |
|---|---|
| `vault_meta` (one row) | `kdf`, `kdf_params`, `salt`, `wrapped_dek`, `recovery_wrapped_dek`, `key_version` |
| `profiles` | `id`, `jurisdiction` (e.g. `AU-QLD`), `sealed` (names, former names), `onboarding_completed` |
| `identifiers` | `profile_id`, `kind` (email, phone, address, former name), `sealed`, `is_contact_mailbox` |
| `brokers` | `slug`, `source` (registry or custom), `data`, `content_hash`, `verify_status`, `removed_at`. Synced from the registry at start; never deleted |
| `requests` | `profile_id`, `broker_slug`, `kind`, `legal_basis`, `channel`, `status`, `ref_token`, `template_id` + version, `sealed` (recipient, subject, body snapshot, identifiers disclosed), `sent_at`, `due_at`, `escalate_after`, `parent_request_id` |
| `request_events` | `request_id`, `type`, `occurred_at`, `sealed` (note, reply excerpt). Append-only |
| `settings` | `key`, `value`, `sealed` |

Stored request states: `draft → sent → acknowledged ⇄ action_required → completed / refused / closed`, and `sent / acknowledged / refused → escalated → completed / closed`. Follow-up is an event that sets a new `due_at`. A re-listing creates a child request.

## M0: Cut, baseline, honesty (done 2026-12-01)

- `CLAUDE.md` with the project category and working rules.
- Original design tagged `pre-local-first`; cloud code removed; AI, scraping and automation parked in `extras/`.
- First successful install, typecheck, lint, test run and build. Next 16.4.6; production dependencies audit clean.
- CI workflow (typecheck, lint, tests, build on Node 22 and 24).
- Honest README; package renamed `remove-me`; planning docs rewritten.

## M1: The proving slice (done 2026-12-01, one gap)

Gap: in Docker only the image build, the non-root user and a 200 from `/setup` are proven (CI). The full slice has not been driven inside a container; M2 extends the CI check to open the database and read the registry.

- Day-one spike (done on the host: `node:sqlite` adopted, Node floor 24.15). Docker still to be proven; if it fails there, switch to `better-sqlite3`.
- `src/lib/db/` (adapter, migrations, repositories), `src/lib/vault/` (create, unlock, lock, session cookie, idle lock, recovery key), `src/proxy.ts`.
- `/setup` and `/unlock`; `src/app/(app)/layout.tsx` with navigation and a Lock button.
- Minimal profile (name, one email, country), one hand-verified Australian registry file, one APP 7 letter, copy to clipboard, "I've sent it", a dashboard line showing the due date.
- File backup and "delete everything".
- Dockerfile and compose file: container binds 0.0.0.0, published as `127.0.0.1:3000`.
- **Done when:** one command starts it with no `.env` → set a passphrase → create the profile → produce the letter → mark sent → restart → locked → unlock → data intact. A wrong passphrase is rejected. An automated test confirms the database file contains no bytes of the test name. The same path passes in Docker.

## M2: Australia complete (done 2026-12-01; brief: `briefs/M2-australia-complete.md`, findings: `reviews/M2-findings.md`)

Gaps: no web form's fields are recorded except Experian's, and nobody has checked that each broker's form has an option for access or correction; three of the thirteen entries (Lusha, Quantium, ZoomInfo) are written to at a general privacy contact rather than a stated request address; no real mail app has opened the link or the `.eml` file; in Docker, CI proves the image, the non-root user and `/healthz` (database and registry), not the full slice.

Scope changed on 2026-12-01: other regimes' letters and rule packs moved out to M3b, and a minimal guided web-form flow moved in from M3, because most Australian brokers take requests only through a form.

- Full profile on the vault: the wizard and profile cards, country-aware addresses, international phone numbers, former names.
- Hardening batch from the M1 review (`reviews/M1-findings.md`).
- Three Australian requests with wording checked against the OAIC's text: APP 7 (stop marketing, name the source), APP 12 (access), APP 13 (correction). The user picks which of their details each request discloses.
- Channels: email (copy, open in mail app, `.eml`), post, and a guided walk through the broker's own web form.
- Registry: structured form fields, verified and unverified entries, `npm run registry:check` in CI, the 59 US seeds converted and hidden as unverified, and an Australian starter set in which every contact detail is read from the broker's own site.
- **Done when:** a fake Australian persona gets from clone to a correct ready-to-send request for a verified Australian broker in under ten minutes, by each channel, and an invalid registry file fails CI.

## M3: Tracking, replies, complaints and escalation (done 2026-12-01; brief: `briefs/M3-tracking-escalation.md`, findings: `reviews/M3-findings.md`)

Gaps: a letter hand-edited or sent from a second tab can differ from the record of what it disclosed; the letter editor and the reply form lose anything typed before the page's scripts load; the upload limit for restore lets a local page make the server hold a lot of memory; someone who got in with the recovery key cannot set a new passphrase.

Scope changed on 2026-12-01: the guided web form was done in M2, and additional household profiles, re-check reminders and recording web forms' fields moved to M3c, to keep this wave reviewable.

- Record replies by hand (acknowledged, asked for something, done, refused, closed); a timeline per request; what a request disclosed is kept as sent.
- Overdue requests, and the complaint to the organisation that the OAIC requires before it will take a complaint.
- The OAIC complaint: each thing its form asks for, filled from the timeline, for the person to paste in.
- Dashboard with counts and a "needs your attention" list; a page of one-off actions (Australia: the Do Not Call Register).
- Change passphrase, new recovery key, restore from a backup file; a batch of Minor findings from the M2 review.
- **Done when:** a request sent more than 30 days ago shows as overdue with a complaint ready to send, and backup → delete everything → restore round-trips.

## M3b: Other countries

- Rule packs and letters for GDPR/UK erasure and objection, CCPA deletion and opt-out, and a generic letter, each checked against the regulator's published text.
- Verification of the US entries people actually need, promoted from unverified one at a time.

## M3c: Household and upkeep (done 2026-12-01; brief: `briefs/M3c-household-upkeep.md`, findings: `reviews/M3c-findings.md`)

Gaps: a large upload the app refuses still costs the server memory on every address but the restore one (deferred to M4); removing a person needs only their first name, with no passphrase prompt; the stated minimum Node version (24.15) has not been run; Lusha's and ZoomInfo's form fields are not recorded.

- Upkeep: the gaps the M3 review left (the record of what a letter disclosed always matching the letter, typing before a page is ready, setting a passphrase from the recovery key, restore without the large body limit).
- Several people in one vault, each with their own details and requests; a household view of the dashboard.
- A reminder to check a broker again after a request is finished (brokers re-acquire data).
- Registry: which kinds of request each channel takes, and the fields of the verified entries' web forms, read from the companies' own forms.

## M4: Ready for strangers (built, checked and CI green on 2026-12-02; brief: `briefs/M4-ready-for-strangers.md`, findings: `reviews/M4-findings.md`; the "done when" below is still open)

- Hardening: a guard in front of the framework (body size, Host and Origin, path normalisation), the Node.js floor checked in CI, a passphrase prompt before a person is removed, and the Minor findings earlier reviews deferred here.
- Registry upkeep: a scheduled link check that identifies itself honestly, and issue forms for "a broker changed its process" and "add a broker".
- Documents: the README rewritten for a stranger (quick start, what the tool can and cannot achieve, a short threat model), `SECURITY.md` (the threat model in full), `CONTRIBUTING.md` (adding and verifying a broker).
- **Done when:** someone other than the owner follows the README on a clean machine and sends a request without help. This needs a real person and stays open until one does.

## M5: Opt-in extras, chosen after real use

- SMTP sending from the user's mailbox and IMAP reply matching by reference code.
- "Add a broker from its privacy-policy URL" using the modules in `extras/`, with current model IDs, a block on private network addresses, and the browser sandbox on.
- Per-broker browser assistance and "am I listed?" checks where they prove reliable.

## How the work runs

- M1 to M4 each run as one wave: a written brief with a runtime checklist → test-first implementers attaching evidence from the real UI → verifier and reviewer concurrently → one fix round for Critical and Important findings → re-check plus one full test run.
- Atomic commits.
- Nothing is sent to a real broker during development.
