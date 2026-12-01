# Project state

Updated: 2026-12-01

## Position

- **Done:** M0 (cut, baseline, honesty), on branch `m0-cut-baseline`.
- **In progress:** M1, the proving slice, on branch `m1-proving-slice`. Storage spike done.

## What runs today

- `npm install && npm run dev` with no environment variables.
- Routes: `/` (status page), `/onboarding` (wizard preview, memory only), `/profile` (reports that storage is unavailable), `/brokers` (59 unverified US seeds, filtered in memory).
- Checks: typecheck, lint, 18 unit tests (crypto only) and build all pass.

## Known gaps carried into M1 and M2

| Gap | Where | Milestone |
|---|---|---|
| Profile save, load and update are placeholders | `src/lib/profile/*` | M1 |
| Key derivation still takes any string and marks keys extractable | `src/lib/crypto/key-derivation.ts:51` | M1 |
| Address form is US-shaped (state, ZIP); phone regex is US-leaning | `src/lib/validation/schemas.ts:9-10,18`, `src/components/forms/fields/AddressField.tsx` | M2 |
| Wizard restarts on reload (state is memory only by design; needs vault-backed draft or acceptance) | `src/stores/wizard-store.ts` | M2 |
| Four `console.error` calls log raw error objects when a profile save fails | `src/components/profile/{Name,Addresses,Phones,Emails}Card.tsx` | M2 |
| Route group is still named `(protected)` though nothing protects it | `src/app/(protected)` | M1 |
| Broker types carry `californiaRegistered` and DB row mappers that the registry will replace | `src/lib/brokers/types.ts` | M2 |
| Tests cover crypto only | `vitest.config.ts` | M1 onward |

## Environment notes

- **Storage spike result (2026-12-01): `node:sqlite` adopted.** It passed in a route handler, a server-rendered page, a server action, vitest and `next build`, sharing one handle through a `globalThis` singleton, on Node 22.23.4 (with an ExperimentalWarning) and Node 24.23.0 (no warning). The build does not open the database when the open is lazy. Vitest needs `server-only` aliased to the package's `empty.js` (done in `vitest.config.ts`). Not yet verified: Docker, and dev-mode hot reload.
- Node floor is 24.15 (`engines`, `.node-version`). This machine's default Node is 22.23.4; Node 24.23.0 is installed through `mise` (`mise exec node@24 -- <command>`).
- Docker is not installed on this machine. The M1 Docker smoke test needs it (or CI).
- The CI workflow has been rehearsed locally on a clean clone but has not yet run on GitHub (nothing has been pushed).
- `npm audit fix` crashes with an npm internal error on this lockfile; advisories were cleared by updating packages directly. Production dependencies audit clean. Dev-tooling advisories remain (eslint and vitest dependency chains: `brace-expansion`, `ajv`, `@humanfs/node`, `@vitest/mocker`).

## Open items for the owner

See `PROJECT.md`: licence, name, legal review of Australian wording.
