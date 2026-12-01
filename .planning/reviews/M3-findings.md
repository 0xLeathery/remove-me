# M3 review and verification findings

Verifier and reviewer ran concurrently on `m3-tracking-escalation` at 8ddb652 (2026-12-01). No Critical findings. Five Important findings went to the fix round; the Minor findings below are recorded here and fixed in batches later.

Suite at 8ddb652, run by the verifier under Node 24: typecheck and lint clean, `registry:check` OK (72 brokers), 917 unit tests, 84 browser tests. The verifier also made about 380 checks of its own through the built app, including about 110 server-action calls the pages do not offer (all refused), 20 hostile restore files, racing restores and passphrase changes, and a scan for personal data in the database, log, URLs and browser storage (none found).

## Important (fix round)

| ID | Source | Where | Problem |
|---|---|---|---|
| I1 | Reviewer SP-1, ST-1 | `src/lib/requests/prepare.ts:369`, `disclosed.ts:44-67` | The record of what a letter disclosed is taken from the profile when the request is marked sent, not from the letter. After a profile edit in between, the record, and the complaint built from it, hold a value the letter never carried |
| I2 | Reviewer SP-2 | `src/lib/requests/complaint.ts:142-277`, `replies.ts:91-94` | A "no response" complaint drafted before a reply is recorded can still be sent afterwards, saying "I have not received a response" |
| I3 | Reviewer SP-3 | `src/lib/requests/wording.ts:90`, `registry/rules/au.yaml` | The complaint's notice says the wording "follows" the OAIC's published complaint template. The wording was written from that template (read 2026-12-01) but is not a copy, and the brief did not record the template |
| I4 | Verifier V1, V2 | `src/lib/db/restore.ts:164-202` | A backup that lost up to a page of its end is accepted and becomes the vault, and a request whose sealed value was in the lost bytes then fails to open. Extra bytes after the database are accepted and kept too. The file's size is never compared with its header |
| I5 | Verifier V4, reviewer SP-6 | `src/lib/requests/complaint.ts:260`, `replies.ts:85`, `lifecycle.ts:63-68` | Later dates are held only to the request's sent date. A complaint dated before the request was overdue, or a refusal dated before the complaint, opens the OAIC step at once and gives its text an impossible order |

## Minor (batch later)

### Requests and complaints
| Where | Problem | Suggested milestone |
|---|---|---|
| `requests/[id]/regulator/page.tsx:31` | The OAIC page answers by address on the day the complaint's reply is due, one day early; the link is not offered and lodging with today's date is refused. A device date one day ahead also lets a complaint be prepared at 30 days. Declared and documented tolerance | Accept; state in the M4 README |
| `src/lib/requests/complaint.ts:58-63` | A complaint for an email or post request reuses the stored address with no check against the registry, unlike a draft request | M3c |
| `src/lib/requests/complaint.ts:90-92` | For a request sent before the as-sent record existed, the complaint takes name and email from the profile as it is now | Accept (legacy data only) |
| `src/lib/db/repositories/requests.ts:369-432` | `saveDraftLetter` and `markRequestSent` guard only on the draft state, so a concurrent "Use the current details" can be overwritten | M3c |
| `requests/[id]/regulator/page.tsx:62` | The dispute-schemes link is whichever source page is listed last in the rule pack | M3c (name the field) |
| `/requests/<id>` | A request whose sealed value cannot be opened gives a bare 500 page; the rest of the app still works | M3c (say what happened) |
| `src/lib/requests/complaint.ts:179` | "More than N days" uses one less than the days elapsed, so the sentence is true on the day. Declared deviation, accepted | None |

### Vault, backup and restore
| Where | Problem | Suggested milestone |
|---|---|---|
| `next.config.ts:35` | The 51 MB body limit applies to every route, and each POST body is held in memory before the guard refuses it: six 50 MB posts took the server to about 1 GB, which it did not release within 8 seconds | M4 (a smaller cap, or a streamed upload outside the proxy) |
| `src/lib/vault/core.ts:485-538` | Both re-key actions need the current passphrase, so someone who got in with the recovery key can set neither. Settings also does not say that an old backup with its old passphrase still opens current data, because the data key never changes | M3c (re-key from the recovery key; say so in Settings) |
| `src/lib/db/index.ts:124-128`, `restore.ts:190` | After a restore the main connection opens the file with `trusted_schema` on and no defensive mode; safe only because the schema match is exact. Defensive mode is skipped silently where the runtime lacks it (not checked on Node 24.15) | M4 |
| `src/lib/db/restore.ts:144-157`, `kdf.ts:35-38` | A restored key record may ask for scrypt settings costing about 2 GB per unlock attempt; plaintext columns of a restored file are not authenticated | M4 threat model |
| `src/lib/db/repositories/one-off-actions.ts:18-56` | The row's existence and date are plaintext, so the file shows the Do Not Call Register was marked and roughly when; not in the README's not-encrypted list. The write is read-modify-write with no transaction | M3c |
| `settings/backup/route.ts:29` | The download arrives chunked with no length, though the route sets one | M3c |
| `POST /setup/restore` | An upload that breaks off logs an uncaught "aborted" error; the server keeps running and no file is left | M3c |

### Tests and tooling
| Where | Problem | Suggested milestone |
|---|---|---|
| `/onboarding`, `e2e/support/flows.ts:49` | A first name typed the instant the wizard appears is wiped, in 3 of about 14 verifier runs. The test helper fills the same way, so the suite can flake (M2 code) | Fix round if the cause is clear, else M3c |
| `e2e/support/app.ts:229-243` | Specs that need the fixture broker start the server directly, so they no longer exercise the start script | M3c |
| `restore.test.ts`, `rekey.test.ts` | Version 1 and 2 backups in tests hold only the key row; the "damaged" case asserts only a refusal; no test races a passphrase change against a new recovery key | M3c |

## Declared deviations, judged acceptable by the reviewer

Part A: "more than N-1 days"; a reason required once the company has replied; the extra moves on a refused request with a complaint; refused requests counted under "needs you"; "Discard this complaint" and "Not done after all"; a draft blocked when its channel has left the entry; the rule-pack field names. Part B: one salt for both wraps, kept on a passphrase change; the restore route's own header checks; international phone form everywhere; an invisible-only subject refused; the fixture server; the larger body limit (with its cost above).

## Not checked by anyone

Docker; a real mail app; browsers other than Chromium; filesystems without hard links; Windows; the real 15-minute idle limit; the stale-recipient and unverified-broker draft notices in a browser (unit tests only); whether an aborted backup download cleans up through the stream's cancel.
