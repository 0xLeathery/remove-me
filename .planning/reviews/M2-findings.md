# M2 review and verification findings

Verifier and reviewer ran concurrently on `m2-profile-registry` at 0e7a050 (2026-12-01). No Critical findings. The four Important findings went to the fix round; the Minor findings below are recorded here and fixed in batches later.

Suite at 0e7a050, run by the verifier under Node 24: typecheck and lint clean, `registry:check` OK (72 brokers), 551 unit tests, 61 browser tests.

## Important (fix round)

| ID | Source | Where | Problem |
|---|---|---|---|
| I1 | Reviewer SP-1, verifier V-01 | `README.md`, `.planning/STATE.md` | The docs describe the tree before the eleven registry entries: 61 files, two verified, no entry honouring a correction, no domain used twice |
| I2 | Reviewer ST-1 | `registry/brokers/us-*.yaml` | The unverified US entries carry contact details nobody checked (three email addresses, form links, a phone number, "email X" sentences), against the project rule. Never shown or offered, but in the repository and copied into `brokers.data` |
| I3 | Verifier V-02, reviewer SP-6 | `src/lib/requests/prepare.ts:90`, `/brokers` | A web form is offered for stop-marketing only. `/brokers` lists access and correction for LiveRamp and ZoomInfo, whose only channel was a form, and the prepare form then offers neither |
| I4 | Second implementer, reviewer SP-3 | `src/lib/requests/mail.ts:17`, `mail-actions.tsx:58-74` | "Open in mail app" is disabled for every letter as written: each encodes to about 2,000 characters, over the brief's 1,800 limit |

Fixed directly, in `a4dbcb0` and after the re-check: the registry-data rows RD-1 to RD-4 (wording in `notes` and `limits` beyond what was read), and a wrong statement in the ZoomInfo entry found on re-reading its policy (its privacy email is a general privacy contact, not only for reports about children).

## Re-check (2026-12-01, at `32354f3`)

The verifier and the reviewer each re-checked their own items against the fix diff. I1 to I4 are fixed. Nothing new is Critical or Important. The verifier's full run under Node 24: typecheck and lint clean, `registry:check` OK (72 brokers), 587 unit tests, build, 66 browser tests. Its probes of the fix diff (the mail button in its three cases, a web form for an un-honoured kind or a broker without one, empty and over-long correction text, unverified entries, the nine kind-and-channel combinations for ZoomInfo, and a scan for the persona after a web-form correction) found no fault.

Also fixed in the fix round, though only Minor: the untrue "only through its own web form" and "takes this request no other way" sentences (reviewer SP-7, verifier V-03 and V-04), a grammar slip, the stale statements in the browser tests' logs, and the test setup that emptied the evidence folder on every run.

New Minor findings from the re-check are in the tables below, marked "re-check".

## Minor (batch later)

### Requests and sending
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/app/(app)/requests/[id]/page.tsx:59,219-241`, `prepare.ts:268-345` | A draft's recipient is a snapshot never re-checked against the registry: if the entry changes or is withdrawn, the draft still offers the old address | M3 |
| `/requests/[id]` (sent), `src/lib/requests/disclosed.ts` | After a profile edit, a sent request's "details disclosed" shows the new value. For a submitted web form there is then no record of what was given | M3 (snapshot at send) |
| `src/lib/requests/disclosed.ts:72` | Takes the first surviving email rather than the contact one, if the contact row is later deleted | M3 |
| `src/app/(app)/requests/actions.ts:35`, `prepare.ts:335` | A body of invisible characters only (U+200B, BOM) is saved and can be marked sent | M3 |
| `src/lib/requests/mail.ts` | For a short letter the `mailto:` link carries the letter in a URL handed to the operating system; a webmail protocol handler would receive it as a query string (by reasoning, not observed). A long letter is copied instead, and stays on the clipboard until something else is copied | State in the M4 threat model |
| `src/lib/requests/mail.ts:52-54` | The link without a body is not length-checked: a long non-ASCII subject typed in the editor can exceed 1,800 characters (re-check) | M3 |
| `/brokers/acxiom-au/prepare` | Acxiom has a form and a United States postal address but no email, and the prepare form selects post first | M3 |
| Letters to `cotality-au`, `domain-au`, `thryv-au` | With no `legal_name`, the letter is addressed to the display name including its parenthesis | When the legal names are read |
| Guided form for US-run forms | Phone to copy is in Australian national form; letters use the international form | M3 |
| `src/app/(app)/brokers/[slug]/prepare/page.tsx:57-88` | The prepare screen does not show the entry's `limits` | M3 |
| `src/app/(app)/dashboard/page.tsx:19`, `requests/[id]/page.tsx:132` | "Overdue" uses the server's date (declared deviation); at most a day late in a UTC container | M3 |

### Registry
| Where | Problem | Suggested milestone |
|---|---|---|
| `registry/brokers/{lusha,zoominfo,quantium}-au.yaml` | Letters of every kind are offered to an address the company gives as a general privacy contact, not as its route for requests. Each entry says so in `limits` or `notes` (re-check: reviewer RD-3 and N-1, verifier N-03) | Owner to confirm; M4 contributor guide should set the rule |
| Registry schema | `honours` is per entry, not per channel. Offering a broker's web form for access or correction assumes the form has that option; nobody has opened the forms to check (fix round) | M3, when form fields are recorded |
| `src/lib/registry/schema.ts:98-106` | The list of fields barred on an unverified entry is kept by hand; a field added later would be allowed unless added there too (re-check) | M3 |
| `src/lib/registry/schema.ts` | `registry:check` passes an unverified file with an email address or phone number written into `origin` or `name` (re-check) | M4 (with the contributor guide) |
| `registry/brokers/apollo-au.yaml:4` | `legal_name` "ZenLeads, Inc." was read without its final full stop being confirmed (re-check) | Next verification |

### Security hardening
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/health.ts:20-47`, `request-guard.ts:127` | Every `/healthz` GET makes a folder, a file and a SQLite write with no throttle, and any page can trigger it | M4 |
| `src/app/setup/page.tsx:16-17` | The "recovery key not saved" screen shows only while the session is unlocked; after a lock or restart `/setup` says "Already set up" | M3 (with passphrase change) |
| Request guard | A GET from another localhost port still counts as activity (carried from M1) | M4 threat model |
| Reverse proxy | Terminating TLS without `X-Forwarded-Proto: https` makes every save fail; on a plain-http network name a form posted before hydration is refused | Document in M4 |

### Tests and tooling
| Where | Problem | Suggested milestone |
|---|---|---|
| `eslint.config.mjs:9` | `.evidence/` is not ignored by lint, so a script left there is linted (re-check) | M3 |
| `src/lib/requests/__tests__/labels.test.ts:6-12` | The test repeats the constant it checks (re-check) | M3 |
| `e2e/support/app.ts:92-103` | A fixture marked verified is copied into the build output; a killed run leaves it there until the next run or build | M3 |
| `next dev` | One run reloaded `/setup` in a loop ("HMR hash mismatch"); not reproduced in five later runs | Watch |

### Code and copy
| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/profile/format.ts:8`, `registry/index.ts:149`, `repositories/requests.ts:185`, `prepare-form.tsx:40`, `security/headers.ts:15-16` | Leftovers: unused `fullName`; `letterChannel` and `createRequest` used only by tests; a duplicated length constant; a comment citing a removed library | M3 |
| `src/lib/validation/profile.ts:19` | One-line fields reject every format character, including the zero-width non-joiner used in Persian and some Indic names | M3b |
| `registry/brokers/*-au.yaml` notes | Notes speak of a company's own "removal" page. Accurate to the pages, and the app's own requests are never called a deletion, but the owner may want different wording | Owner |

## Declared deviations, judged acceptable by the reviewer

Former names stored as identifier rows; cards and wizard rewritten with native selects and no confirmation dialog; `style-src 'unsafe-inline'` kept; "Keep this vault" on the not-saved screen; `/healthz` probing with a scratch file; middle name never put in a request; web-form requests going through the identifier checkboxes; `source` not offered as its own kind; `form_fields` optional; "overdue" on the server's date; `Origin: null` accepted only with `Sec-Fetch-Site: same-origin`; one domain allowed in entries for different countries.

## Not checked by anyone

Opening the `.eml` in a real mail app; clicking the `mailto:` link; the guided fields against the live Experian form; Docker and the new CI steps (nothing pushed yet); browsers other than Chromium; Windows; the real 15-minute idle limit; `next dev` beyond smoke runs.

## Minor findings fixed in M3 Part B (2026-12-01, not yet re-checked by the verifier or the reviewer)

From the tables above, by row:

- Requests and sending: the first email rather than the contact one (`disclosed.ts`); a body of invisible characters only; the link without a body not length-checked; Acxiom's prepare form selecting post first (the order is now email, web form, post); the phone to copy on the guided form in national form (now international everywhere); the prepare screen not showing `limits`.
- Registry: the hand-kept list of fields barred on an unverified entry (now held to the schema by a test).
- Security hardening: `/healthz` writing on every request (now at most once in 30 seconds); the "recovery key not saved" screen lost after a lock or restart (now a warning on every screen until the key is confirmed or replaced).
- Tests and tooling: `.evidence/` not ignored by lint; the test that repeated its constant (removed); the fixture copied into the build output (the test server now runs from a stand-in folder outside the build, and `test-fixtures/` no longer travels with the build).
- Code and copy: unused `fullName`, `letterChannel` and `createRequest` removed; one `CORRECTION_MAX_LENGTH` (`src/lib/requests/limits.ts`); the comment in `security/headers.ts` now names only the library that needs inline styles.

Fixed in M3 Part A: the draft recipient never re-checked against the registry; the sent request following later profile edits; "overdue" on the server's date.

Still open from those tables: the `mailto:` and clipboard rows for the M4 threat model; letters addressed to a display name with a parenthesis; the registry rows other than the field list; the GET-from-another-port and reverse-proxy rows; `next dev` reloading once; one-line fields rejecting the zero-width non-joiner; the "removal" wording in registry notes.
