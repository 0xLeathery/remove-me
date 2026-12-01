# Project state

Updated: 2026-12-01

## Position

- **Done:** M0 (cut, baseline, honesty), on branch `m0-cut-baseline`.
- **In progress:** M1, the proving slice, on branch `m1-proving-slice`. Part 1 (storage, vault, request guard, setup/unlock/lock screens, end-to-end harness) is done; checklist R1 to R7 and R15 pass. Part 2 (profile, registry, letter, requests, dashboard, backup, delete-everything, Docker; R8 to R14 and R17) is not started.

## What runs today

- `npm install && npm run dev` with no environment variables.
- The dev and start servers bind 127.0.0.1. `src/proxy.ts` answers 403 to any request whose Host is not a loopback name (or listed in `REMOVE_ME_ALLOWED_HOSTS`) and to non-GET requests with a foreign Origin.
- Routes: `/` (redirects by vault state), `/setup` (passphrase, then the recovery key once), `/unlock` (passphrase or recovery key), and behind the vault `/dashboard`, `/brokers`, `/requests`, `/profile`, `/settings`. Those five are guarded placeholder pages with navigation and a Lock button; they hold no data yet.
- Storage: `src/lib/db` (SQLite file in `REMOVE_ME_DATA_DIR`, default `./data`, created at setup; full M1 schema, migration 1). Vault: `src/lib/vault` (scrypt, wrapped data key, recovery key, session cookie `rm_session`, idle auto-lock after 15 minutes or `REMOVE_ME_IDLE_LOCK_SECONDS`, sealing bound to table and row).
- Checks: typecheck, lint, unit tests (crypto, db, vault, request guard), build, and `npm run e2e` (Playwright, Chromium; evidence in `.evidence/m1/`) all pass under Node 24.

## Known gaps carried into M1 and M2

| Gap | Where | Milestone |
|---|---|---|
| No profile storage yet: the placeholders are gone and the repositories are not written. The wizard's review step and the profile cards now take their save function as a prop and are not mounted anywhere | `src/components/forms/wizard/ReviewStep.tsx`, `src/components/profile/*Card.tsx` | M1 part 2 (minimal form), M2 (wizard) |
| Address form is US-shaped (state, ZIP); phone regex is US-leaning | `src/lib/validation/schemas.ts:9-10,18`, `src/components/forms/fields/AddressField.tsx` | M2 |
| Wizard restarts on reload (state is memory only by design; needs vault-backed draft or acceptance) | `src/stores/wizard-store.ts` | M2 |
| Four `console.error` calls log raw error objects when a profile save fails | `src/components/profile/{Name,Addresses,Phones,Emails}Card.tsx` | M2 |
| Broker types carry `californiaRegistered` and DB row mappers that the registry will replace | `src/lib/brokers/types.ts` | M2 |
| The end-to-end restart check (R6) can only compare the vault record; it must also check profile and request data once they exist | `e2e/vault.spec.ts` | M1 part 2 |
| The end-to-end server helper runs `next start`; it needs to follow the packaging change when `output: 'standalone'` is added | `e2e/support/app.ts` | M1 part 2 |
| No rate limit on unlock attempts beyond the cost of scrypt; the screen left open in a tab is not blanked when the idle lock fires | `src/lib/vault/core.ts`, `src/app/(app)/layout.tsx` | M4 |
| Broker list components and `seed-data.ts` are unused until the registry lands | `src/components/brokers/*`, `src/lib/brokers/seed-data.ts` | M2 |

## Environment notes

- **Storage spike result (2026-12-01): `node:sqlite` adopted.** It passed in a route handler, a server-rendered page, a server action, vitest and `next build`, sharing one handle through a `globalThis` singleton, on Node 22.23.4 (with an ExperimentalWarning) and Node 24.23.0 (no warning). The build does not open the database when the open is lazy. Vitest needs `server-only` aliased to the package's `empty.js` (done in `vitest.config.ts`). Not yet verified: Docker. Dev mode starts and serves pages (smoke-tested); hot reload with an unlocked vault has not been exercised.
- Node floor is 24.15 (`engines`, `.node-version`). This machine's default Node is 22.23.4; Node 24.23.0 is installed through `mise` (`mise exec node@24 -- <command>`).
- Docker is not installed on this machine. The M1 Docker smoke test needs it (or CI).
- The CI workflow has not yet run on GitHub (nothing has been pushed). Its end-to-end job (Playwright browser install on Ubuntu) has not been rehearsed at all.
- `npm run dev` (Next 16.4) writes an `AGENTS.md` into the repository root unless `agentRules: false` is set in `next.config.ts`. It is not committed; decide whether to keep or disable it.
- After moving or deleting a route, `npm run typecheck` can fail on stale `.next/types` until the next `npm run build`.
- `npm audit fix` crashes with an npm internal error on this lockfile; advisories were cleared by updating packages directly. Production dependencies audit clean. Dev-tooling advisories remain (eslint and vitest dependency chains: `brace-expansion`, `ajv`, `@humanfs/node`, `@vitest/mocker`).

## Open items for the owner

See `PROJECT.md`: licence, name, legal review of Australian wording.
