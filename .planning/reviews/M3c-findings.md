# M3c review and verification findings

Verifier and reviewer ran concurrently on `m3c-household-upkeep` at c16389c (2026-12-01). One Critical finding and four Important ones went to the fix round; one Important item (memory on ordinary routes) is deferred to M4 by the owner's decision, with the reason below. The Minor findings are recorded here and fixed in batches later.

Suite at c16389c, run by the verifier under Node 24.23: typecheck and lint clean, `registry:check` OK (72 brokers), 1,263 unit tests, build, 119 browser tests.

What held under the verifier's probing: every address and server action that names a request by ID (15 addresses and 27 direct calls with the other person's IDs changed nothing); a request prepared with the other person's identifier IDs carried none of their details; removal (no orphan rows, nothing of the removed person left in the file, free pages included); one accepted write out of 21 concurrent ones on a draft; setting a passphrase from the recovery key under seven kills of the server; restore refusing 18 foreign-host, foreign-origin and cross-site variants; all 45 kind-and-channel pairs of the 13 verified entries, each opening the form meant for it; the reminder's 179, 180 and 181-day edge.

## Critical (fix round)

| ID | Source | Where | Problem |
|---|---|---|---|
| C1 | Verifier V1 | `/profile`; `src/components/profile/ProfileCard.tsx:53`, `src/app/(app)/layout.tsx:84`, `src/app/(app)/profile/actions.ts:42` | In one tab, through the normal screens: open "Edit" on a profile card as one person, switch person in the header, and the card stays in edit mode holding the first person's values under the second person's name. Save writes them into the second person's profile: their address is replaced and lost, their contact email becomes the other's, and they can be renamed |

## Important (fix round)

| ID | Source | Where | Problem |
|---|---|---|---|
| I1 | Verifier V2, reviewer ST-1, ST-2 | `profile/actions.ts:42`, `other-actions/actions.ts:32`, `brokers/actions.ts:42`, `people/actions.ts:158`, `src/lib/profile/remove.ts:45`, `one-off-actions.ts:70-85` | Actions that carry no ID apply to whoever is active when they arrive. From a tab that has not yet noticed a switch: "Save name" renamed the other person, "I've done this" was recorded for them, "Prepare request" made a draft for them, and a one-off mark racing a removal landed on the remaining person. The state file said such forms are refused by the server |
| I2 | Reviewer SP-1, ST-9, ST-10 | `README.md:28-30`, `.planning/STATE.md:18,116,136,187,213`, `src/lib/db/defensive.ts:27-30` | The docs say no shipped entry uses `kinds`, `form_fields` or `form_note`; seven do. The README says a removed person is "overwritten in the file" with no word on the journal or earlier backups, and that a middle name is never included (a form that requires one gets it). A comment claims a per-connection check that runs once at start |
| I3 | Reviewer ST-4, verifier V5 | `src/lib/requests/as-sent.ts:38-125`, `complaint.ts:116-118`, `recheck.ts:175` | The as-sent rule misjudges common edits. Taking ", Australia" off the address line drops the address from the record though the letter still carries street, suburb and postcode. A curly apostrophe or reordered name drops the name, which blocks any complaint or new request for good. The brief's rule for name and contact email was wrong: they identify the sender and should always stay in the record |
| I4 | Reviewer R-1 to R-4 | `registry/brokers/{apollo,zoominfo,lusha,acxiom}-au.yaml` | Four notes said slightly more than was read from the forms. Fixed directly by the owner before the fix round (Apollo's note no longer tells the person which address to give; ZoomInfo's says its correction route is an inference; Lusha's names the page that carries the links; Acxiom's mentions the CAPTCHA) |

## Important, deferred to M4 by the owner

| ID | Source | Where | Problem and reason for deferring |
|---|---|---|---|
| D1 | Verifier V3, reviewer A3 | any route under `src/proxy.ts` | Checklist item A-R6 is met for the restore route (a refused 50 MB post holds nothing) and not for ordinary routes: six refused 50 MB cross-site posts raised the server's memory by about 90 to 120 MB, part of which it kept. Next.js reads the whole body before the proxy can answer, and lowering its body limit changed nothing measurable. A real fix needs a check in front of Next.js (in the start script's own server), which changes how the app is started and packaged and belongs with M4's hardening. The cost is memory on the person's own machine, caused by a page they have open; no data is exposed |

## Minor (batch later)

### People
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/vault/core.ts:488-489`, `vault-watch.tsx:156-161` | Any switch gives a new mark, even to the same person; other tabs then reload without asking and lose unsaved typing | M4 |
| `src/lib/profile/remove.ts:31` | Removal accepts the first name in any case and with spaces around it, though the message says "exactly as it is shown" | Fix round (wording) |
| `src/app/(app)/people/actions.ts:81` | The section to return to is read from a plain object by a posted name | Fix round (one line) |
| Removal | No passphrase prompt: an unlocked, unattended session can remove a person with their first name. Two people with the same first name cannot be told apart by the typed-name check | Owner to decide |
| `unreadable-request.tsx:118`, `layout.tsx:43` | Any unreadable sealed value is reported as "this request cannot be read", including an identifier's; one damaged profile row fails every page for everyone, because the header opens every name | M4 |
| `src/app/__tests__/other-profile.test.ts:628-691` | The fail-closed lists cover the action modules and two repositories; exports of the identifier, profile and one-off repositories are not listed | M4 |
| Not tested in a browser | Eight people and the "vault full" screens; two people with one first name; a reminder on "Everyone"; removal under a kill; both recipient notices | M4 |

### Requests
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/requests/prepare.ts:413-415` | A web form's record is the profile at "I've submitted it"; an edit after the guide was shown seals values the person never copied | M4 |
| `src/lib/requests/recheck.ts:170` | A new request from a reminder carries the current contact email when it changed, without saying so; the old request's timeline keeps naming the new draft after it is discarded | M4 |
| `src/lib/requests/complaint.ts:113-115,470-471` | For a request sent before records were kept, the complaint's details are re-read from the profile when it is sent | Accept (legacy data only) |
| `src/app/setup/restore-backup.tsx:58-67` | The restore file input is outside the wait-for-scripts group: a file chosen before the scripts load is not seen | M4 |

### Server
| Where | Problem | Suggested milestone |
|---|---|---|
| `GET /settings/backup` | The download carries no length: Next.js removes that header from every route handler's answer. A cut download is still detected by the restore check | Accept |
| Next.js path normalisation | Trailing-slash and doubled-slash addresses answer a 308 before the Host and Origin guard and without the content security policy; the redirected request is then refused and nothing is stored | M4 (with D1) |
| Node 24.15 | The stated minimum was not run by anyone; everything ran on 24.23 | M4 (a CI job on the minimum) |

## Declared deviations, judged acceptable by the reviewer

Part A: no complaint when the sent letter no longer carried name and contact email (superseded by I3); a middle name given to a form only where the form requires it; the complaint recipient check covering web-form requests' complaints; a header with no usable size reported as not a vault; the restore route answering other methods itself; the page version sent only with wording writes; a draft blocked when its stored form no longer takes its kind. Part B: `secure_delete` on every connection; removal acting on the active person; "Add a person" in Settings; "Everyone" as its own page; the reminder due from the day after the 180th day and answered for good; "Prepare a new request" disclosing only details the old record held and the profile still gives unchanged; request pages of a vault with no profile going to onboarding; a test setting a second person's country in the database file because the form offers only Australia.

## Not checked by anyone

The complaint recipient against a changed registry in a browser; the defensive database settings on Node 24.15; version 1 and 2 backups migrating in a browser; browsers other than Chromium; Docker beyond CI; a real mail app. The reviewer did not read the browser specs' bodies, most unit-test bodies, the start script and fixture-server change, or four small UI components.
