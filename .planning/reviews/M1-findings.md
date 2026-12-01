# M1 review and verification findings

Verifier and reviewer ran concurrently on `m1-proving-slice` at d0b55cb (2026-12-01). No Critical findings. The two Important findings went to the fix round; the Minor findings below are recorded here and fixed in batches later.

## Important (fix round)

| ID | Source | Where | Problem |
|---|---|---|---|
| I1 | Reviewer | `package.json` scripts (`dev`, `build`) | Next.js telemetry is disabled only in the Dockerfile, so the README's own commands make a network call |
| I2 | Verifier | `src/lib/vault/index.ts:99-104`, `src/app/(app)/layout.tsx:19` | After the idle auto-lock, Back re-displays the profile and the letter from the client router cache without unlocking |

## Minor (batch later)

### Security hardening
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/vault/index.ts:77-82` | Session cookie is not port-scoped: other services on the same host name receive it and could replay it with no Origin | Document in the M4 threat model |
| `src/lib/security/request-guard.ts:72` | A POST with no Origin passes; rejecting `Sec-Fetch-Site: cross-site` would tighten it | M2 |
| `src/lib/security/request-guard.ts:72` | GETs from another localhost port carry the cookie and count as activity, holding the vault open | M2 |
| `src/lib/security/request-guard.ts:59-60` | Origin scheme is ignored when Host has no port | M2 |
| `src/lib/security/request-guard.ts:34-40,68` | An allowed-hosts entry written with a port never matches, silently | M2 |
| `next.config.ts` | No frame-ancestors, CSP, nosniff or Referrer-Policy on pages; `X-Powered-By` is sent | M2 |
| `src/lib/vault/kdf.ts:64-70`, `src/app/unlock/actions.ts:22` | No unlock backoff; the serial queue is unbounded | Before promoting LAN use |
| `src/lib/db/index.ts:53-56` | A hand-run standalone server binds 0.0.0.0 and keeps the vault in the build folder; refuse to start in that case | M2 |
| `src/lib/vault/core.ts:299-302` | Idle lock is lazy: with no further request the key stays in memory | M2 (an unref'd timer) |
| `src/app/(app)/settings/actions.ts:26-27` | Delete-everything removes files before clearing the key | M2 |
| `src/lib/db/index.ts:104-111` | Database file is created with the default mode, then chmod'ed | M2 |
| `src/lib/registry/index.ts:47-54` | Recipient addresses are read from the plaintext `brokers.data`; an edit that keeps the hash is never repaired | M2 (read from the registry in memory) |

### Correctness and robustness
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/vault/core.ts:254` vs `:123` | Passphrase length is measured after normalisation at setup but before it at unlock | M2 |
| `src/lib/vault/kdf.ts:58-60` | NFKC normalisation is not recorded in `vault_meta` | M2 |
| `src/app/setup/actions.ts:31-32` | A passphrase of twelve spaces is accepted | M2 |
| `src/app/setup/setup-flow.tsx:75-91` | A reload at the recovery-key step leaves a vault whose recovery key was never seen; the screen does not say how to recover | M2 |
| `src/lib/requests/prepare.ts:132-133` | No lower bound on the sent date; a sent request cannot be corrected | M3 |
| `src/app/(app)/requests/actions.ts:24-27` | A letter body of only spaces is saved | M2 |
| `src/app/(app)/brokers/actions.ts:28` | Every "Prepare request" click makes a new draft; drafts cannot be discarded | M2 |
| `src/app/(app)/requests/[id]/page.tsx:27,83` | The wording notice follows the current template flag, not the request's stored version or whether the body was edited | M2 |
| `src/lib/db/repositories/profiles.ts:95-96,125` | Two concurrent first saves can insert two profile rows | M2 |
| `src/lib/db/index.ts:95-97` | A failing ROLLBACK hides the original error | M2 |
| `src/lib/registry/load.ts:37-38` | A missing registry directory loads as empty and marks every broker removed | M2 |
| `src/lib/db/backup.ts:24-31` | The temp copy survives a kill mid-request; the file is buffered whole in memory | M3 |
| `src/lib/dates.ts:59-61`, `compose.yaml` | "Today" is the server's local date; the container is UTC | M2 (take the date from the browser or a setting) |

### Tests and CI
| Where | Problem | Suggested milestone |
|---|---|---|
| `e2e/*`, `src/**/__tests__` | No test calls a server action without a session or sends delete-everything with a wrong confirmation (the verifier checked both by hand) | M2 |
| `.github/workflows/ci.yml:49-61` | The Docker check only fetches `/setup`, which never opens SQLite, writes `/data` or reads the registry | M2 |
| `e2e/` | `toPass` retry wrappers suggest clicks before hydration are dropped (unconfirmed) | M2 |

### Accepted as designed
- Registry sync runs on the first broker read, not at server start, so no database exists before setup.
- Region, brokers contacted, dates and reference codes are plaintext columns, as the data model says. The README states this.
- Extras beyond the brief: sent date capped at today plus one day, a `/requests` list, "Save changes" on a draft, dashboard counters.

## Not verified by anyone
Docker build and run; the CI workflow on this branch; browsers other than Chromium; `next dev` beyond a smoke run; Windows; the real 15-minute idle limit (only short limits).
