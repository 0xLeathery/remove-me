# Project state

Updated: 2026-12-01

## Position

- **Done:** M0 (cut, baseline, honesty), on branch `m0-cut-baseline`.
- **Built, verified and reviewed except Docker:** M1, the proving slice, on branch `m1-proving-slice`. Checklist R1 to R16 were confirmed at runtime by an independent verifier; a reviewer found no Critical issues; the two Important findings were fixed and re-checked (`.planning/reviews/M1-findings.md`). R17 (Docker) is implemented but **has never been run** on this machine: Docker is not installed here, so CI is its first run.

## What runs today

- `npm install && npm run dev` with no environment variables. `npm run build && npm start` runs the production build (the standalone server) the same way.
- The dev and start servers bind 127.0.0.1. `src/proxy.ts` answers 403 to any request whose Host is not a loopback name (or listed in `REMOVE_ME_ALLOWED_HOSTS`) and to non-GET requests with a foreign Origin.
- The whole slice, through the browser: `/setup` (passphrase, recovery key once) → `/profile` (first name, last name, one contact email, Australia and a state or territory) → `/brokers` (the two registry entries with channel, limits, verification date and source link) → "Prepare request" for Equifax Australia Marketing Services → `/requests/[id]` (letter preview, editable subject and body, the wording notice, the address to email it to, "Copy letter", "I've sent it" with a sent date) → `/dashboard` (state, sent date, due date, "Overdue" worked out at render time) → restart → `/unlock` → everything intact. `/requests` lists all requests. `/settings` has "Download backup" and "Delete everything".
- Storage: `src/lib/db` (SQLite file in `REMOVE_ME_DATA_DIR`, default `./data`, created at setup; migration 1) with repositories in `src/lib/db/repositories` (profiles, identifiers, brokers, requests, request events). Names, the email, the letter and event notes are stored only in `sealed` columns. Plaintext columns hold the jurisdiction code, broker, kind, channel, status, reference code, template ID and version, and the sent and due dates.
- Vault: `src/lib/vault` (scrypt, wrapped data key, recovery key, session cookie `rm_session`, idle auto-lock after 15 minutes or `REMOVE_ME_IDLE_LOCK_SECONDS`, sealing bound to table and row).
- Registry: `registry/brokers/*.yaml` and `registry/rules/au.yaml`, validated by strict zod schemas (`src/lib/registry`). Brokers are upserted into the `brokers` table by slug and content hash the first time brokers are read after the database is opened (so never before setup); a broker that leaves the registry is marked removed, not deleted. The files travel with the build through `outputFileTracingIncludes`.
- Letter: `src/lib/requests/templates/au-app7.ts`, version 1, `wordingVerified: true`, with snapshot tests. Wording checked on 2026-12-01 against the OAIC's published text of APP 7.6 and 7.7; the closing line follows the OAIC's rule that a complaint goes to the organisation first and to the OAIC after 30 days. Reference codes look like `RM-7F3K2Q`. Due date = sent date + the response time stated in the letter (30 days from the AU rule pack).
- Packaging: `output: 'standalone'`. `npm run build` also copies the browser assets into `.next/standalone`; `npm start` runs `scripts/start.mjs`, which pins 127.0.0.1 and keeps the data directory outside the build folder. `Dockerfile` (Node 24 slim, user `node`, data in `/data`) and `compose.yaml` (published on `127.0.0.1:3000`).
- Checks, all passing under Node 24: typecheck, lint, 214 unit tests, build, and `npm run e2e` (25 Playwright tests in Chromium against the standalone server; evidence in `.evidence/m1/`).

## Not verified

| What | Why | Where it will be |
|---|---|---|
| The Docker image builds, starts and answers `/setup`; `node:sqlite` works in the container; the volume is writable by user `node` | Docker is not installed on this machine. Locally, only this was done: the standalone folder was copied outside the repository and run with `node server.js`, and setup, profile, brokers, a letter and a backup worked there | CI job `docker` (never run) |
| The CI workflow itself (three jobs) | Nothing has been pushed | First push |
| The letter's legal wording, by a lawyer | Checked against the OAIC's published text (read in a browser, 2026-12-01), not by a lawyer. The app says so on the letter | Owner / legal review (see `PROJECT.md`) |
| The Experian form's field list | The Experian page was read in a browser, but the list of form fields comes from an automated fetch of the same page (the form did not expose its labels to the page reader). The Equifax email and postal address were read in a browser from its privacy policy (dated 15 July 2025). Acxiom Australia's site would not load and is not in the registry | Owner |
| "Copy letter" outside Chromium, or when the app is reached by a non-loopback host name over http (the clipboard API needs a secure context; the button then tells the user to copy by hand) | Tests run in Chromium on 127.0.0.1 only | M2 |
| `npm start` on Windows | Not available here | M4 |
| Dev mode beyond a smoke test (setup and a profile save were driven once in `next dev`); hot reload with an unlocked vault | Not part of the checklist | Ongoing |

## Known gaps carried into M2 and later

| Gap | Where | Milestone |
|---|---|---|
| Profile is the minimal form only: one name, one email, country and region. The wizard's review step and the profile cards take their save function as a prop and are not mounted anywhere | `src/app/(app)/profile`, `src/components/forms/wizard/ReviewStep.tsx`, `src/components/profile/*Card.tsx` | M2 |
| The letter always lists the name and the contact email; there is no screen for choosing identifiers (the template already accepts a list) | `src/lib/requests/prepare.ts`, `src/lib/requests/templates/au-app7.ts` | M2 |
| Every "Prepare request" click makes a new draft; a draft cannot be discarded and a sent request cannot be corrected or closed | `src/app/(app)/brokers/actions.ts`, `src/lib/db/repositories/requests.ts` | M2 / M3 |
| Experian Australia is web-form only: the broker page links to its form and lists the fields, but there is no guided mode and nothing to track | `src/app/(app)/brokers/page.tsx` | M3 |
| "Today" (the letter date, the default sent date, the overdue check) is the server's local date. In the container that is UTC unless `TZ` is set, so it can be up to a day behind an Australian user; a sent date one day ahead of the server's date is accepted for that reason | `src/lib/dates.ts`, `src/lib/requests/prepare.ts` | M3 |
| Backup can be downloaded but not restored from inside the app (putting the file back by hand works and is tested) | `src/app/(app)/settings` | M4 |
| The registry files are read once per process; editing one needs a restart | `src/lib/registry/index.ts` | M2 |
| Address form is US-shaped (state, ZIP); phone regex is US-leaning | `src/lib/validation/schemas.ts:9-10,18`, `src/components/forms/fields/AddressField.tsx` | M2 |
| Wizard restarts on reload (state is memory only by design; needs vault-backed draft or acceptance) | `src/stores/wizard-store.ts` | M2 |
| Four `console.error` calls log raw error objects when a profile save fails (components not mounted today) | `src/components/profile/{Name,Addresses,Phones,Emails}Card.tsx` | M2 |
| Old broker types (`californiaRegistered`, DB row mappers), list components and `seed-data.ts` are unused; the registry replaced them | `src/lib/brokers/*`, `src/components/brokers/*`, `src/lib/validation/broker-schemas.ts` | M2 (remove) |
| No rate limit on unlock attempts beyond the cost of scrypt | `src/lib/vault/core.ts` | M4 |
| `npm run dev` and `npm run build` now run Next.js through `scripts/next.mjs`, which sets `NEXT_TELEMETRY_DISABLED=1`; running `npx next ...` directly skips it. Separately, `next dev` and `next build` (16.4) ask registry.npmjs.org for the newest Next.js version (the upgrade reminder), which that variable does not turn off; `experimental.agentUpgrade: false` in `next.config.ts` now disables the reminder. Because that also silences Next's security-advisory prompt, CI should gain an `npm audit` step. One call may remain in dev only: Next's source (`hot-reloader-shared-utils.js`) fetches its version tags from registry.npmjs.org when a browser connects to the dev server, ungated by either setting. The verifier saw no external attempt from `npm run build` or from `npm run dev` driven by plain HTTP requests, which do not open that connection, so this is read from source and not observed. The running app (`npm start`, Docker) makes no network calls | `scripts/next.mjs`, `next.config.ts` | M4 (add `npm audit` to CI) |

## Environment notes

- **Storage spike result (2026-12-01): `node:sqlite` adopted.** It passed in a route handler, a server-rendered page, a server action, vitest and `next build`, sharing one handle through a `globalThis` singleton, on Node 22.23.4 (with an ExperimentalWarning) and Node 24.23.0 (no warning). The build does not open the database when the open is lazy. Vitest needs `server-only` aliased to the package's `empty.js` (done in `vitest.config.ts`). Not yet verified: Docker.
- Node floor is 24.15 (`engines`, `.node-version`). This machine's default Node is 22.23.4; Node 24.23.0 is installed through `mise` (`mise exec node@24 -- <command>`).
- Docker is not installed on this machine.
- The CI workflow has not yet run on GitHub (nothing has been pushed). Its end-to-end job (Playwright browser install on Ubuntu) and its Docker job have not been rehearsed at all.
- With `output: 'standalone'`, `next start` still answers but prints a warning that it does not work with that setting. Use `npm start`. The standalone server changes its working directory to `.next/standalone`; `scripts/start.mjs` therefore sets `REMOVE_ME_DATA_DIR` to an absolute path first. Running `node .next/standalone/server.js` by hand without that variable would put the vault inside the build folder, where the next build deletes it.
- The build's file tracer also picked up source files whose paths resemble the registry folders (for example `src/lib/brokers`); `outputFileTracingExcludes` keeps `src/` out of the standalone folder.
- `agentRules: false` in `next.config.ts` stops `next dev` (Next 16.4) writing an `AGENTS.md` into the repository root. `logging.serverFunctions: false` stops it printing server action calls with their arguments.
- `npx playwright test <file>` empties `.evidence/m1/` first, like every run. Run the whole suite (`npm run e2e`) to have the full evidence set.
- After moving or deleting a route, `npm run typecheck` can fail on stale `.next/types` until the next `npm run build`.
- `npm audit fix` crashes with an npm internal error on this lockfile; advisories were cleared by updating packages directly. Dev-tooling advisories remain (eslint and vitest dependency chains: `brace-expansion`, `ajv`, `@humanfs/node`, `@vitest/mocker`). Production dependencies audit clean (`npm audit --omit=dev`, re-run after the `yaml` package was added).

## Open items for the owner

See `PROJECT.md`: licence, name, legal review of Australian wording. Licence decided 2026-12-01: MIT.
