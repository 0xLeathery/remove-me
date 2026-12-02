# M4 brief: ready for strangers

Branch `m4-ready-for-strangers`, stacked on `m3c-household-upkeep`. One implementer builds Part A (hardening and the items earlier reviews deferred to M4). The owner writes Part B (the documents a stranger reads) and adds them when Part A is finished, so **the implementer does not edit `README.md`, `SECURITY.md` or `CONTRIBUTING.md`**. Read `CLAUDE.md` first; its rules are binding. The reasons behind Part A are in `.planning/reviews/M1-findings.md` to `M3c-findings.md` (rows marked M4).

## Goal

Someone who has never seen the project can clone it, start it with one command, understand what it can and cannot do for them and what it protects against, and send a request. Someone who wants to add a broker knows the rules.

## Part A: hardening (implementer)

### A1. A guard in front of the framework (findings D1 in `M3c-findings.md`)
Today Next.js reads a whole request body before the app's guard can refuse it (about 20 MB kept per refused 50 MB cross-site post), and answers trailing-slash and doubled-slash addresses with a redirect before the Host and Origin guard runs and without the security headers.
- Put the Host, Origin and `Sec-Fetch-Site` checks, a body-size cap by `Content-Length` (and a hard cap on bytes actually received for bodies with no length), and the path normalisation in front of the framework for the production server: `npm start` and the Docker image must both go through it. Evaluate a Next.js custom server (`next()` with your own `http.createServer`) against a small forwarding server in the start script that passes accepted requests to the framework on a loopback port or socket nobody else can reach; choose the one that keeps `output: 'standalone'`, the Docker image and `scripts/start.mjs` working, and say why.
- The cap is small for every address (enough for the app's largest form) and 50 MB for `/setup/restore` only. The in-app guard in `src/proxy.ts` and the restore route's own checks stay as a second layer: the front guard reuses the same functions, not a copy.
- Acceptance, measured the way the M3c verifier did (`.evidence/m3c/verifier/memory-refused-50MB-posts.log`): six refused 50 MB cross-site posts to `/unlock` and to `/dashboard` raise the server's resident memory by no more than a few megabytes; `GET /dashboard/` with a foreign Host is refused, not redirected; every earlier browser check still passes through the new front.
- If neither approach can be made to work without destabilising packaging, stop, leave the app as it is, and report the numbers and what blocked it. Do not ship a half-working front.

### A2. The Node.js floor
- CI gains a job that runs typecheck, the unit tests and the build on exactly Node 24.15.0 (the stated minimum), using `actions/setup-node`. Do not download or run any Node binary locally.
- At start the server refuses to run on an older Node, with a message naming the version needed.

### A3. Removing a person needs the vault's secret
- "Remove this person" asks for the passphrase (or the recovery key, for a session unlocked with it) as well as the first name, verified on the server by opening the wrap, before anything is removed.

### A4. Deferred Minor batch
1. The header never names a person other than the one whose page is shown: the tab-side check compares the page's own mark, not only the layout's.
2. An unreadable sealed value says which kind of thing could not be read (a request, a detail, a person's name); one person's unreadable name does not fail every page for everyone (show "A person whose name cannot be read" and keep the rest working).
3. The restore file input sits inside the wait-for-scripts group.
4. A web-form request's record is what the guided page showed: if the chosen details changed between showing the page and "I've submitted it", the press is refused with "your details changed; reload".
5. A new request made from a reminder says so when its contact email differs from the old request's; a discarded new draft is no longer named on the old request's timeline.
6. The as-sent rule judges an address by its structured first line (not the text before the first comma), and the README-facing limits are listed in `.planning/STATE.md` for the owner to document.
7. `registry:check` refuses an unverified file whose `name` or `origin` holds an email address, a web address or a phone-like number, and a `form_note` that holds a bare domain.
8. A restored key record may not ask for more work than this build's own key settings allow (refuse a file whose scrypt cost is above the build's own; say why).
9. Browser tests the implementers named as missing: eight people and the "vault full" screens; two people with the same first name (switching, the header, removal with the secret); a check-again reminder on "Everyone"; both recipient notices (a draft and a complaint) with the fixture broker.

### A5. Upkeep of the registry
- `scripts/registry-links.mjs` and a scheduled workflow (weekly, and on demand) that request each verified entry's `source_url`, form links and the rule pack's source pages, and write a table of results to the job summary. It identifies itself honestly (a User-Agent naming this project's link check and its repository; never a browser's), sends no cookies and nothing personal, follows redirects, waits between requests to one host, and treats "refused to automated clients" (401, 403, 429) as "could not check", not as broken. The job fails only when an address is gone (DNS failure, 404, 410). It never runs in the ordinary CI job or in tests; its own tests use a local server.
- Issue forms in `.github/ISSUE_TEMPLATE/`: "A broker changed its process" (which entry, what changed, the page that shows it, the date read) and "Add a broker" (the company, its own privacy page, the contact detail and where on the page it is, the date read), each stating the rule that details come only from the company's own site and that no personal information belongs in an issue. Blank issues stay allowed.

## Part B: documents (owner; listed so the implementer knows what not to write)

`README.md` rewritten for a stranger: what the tool does and does not do (Australia first; no right to erasure, so no "deletion"); quick start (Node and Docker); the path from a new vault to a sent request, a complaint and the regulator; what is and is not encrypted; the household's single trust boundary; backups; a short threat model with a link to the full one; status and limits; licence; not legal advice. `SECURITY.md`: the threat model in full (what the vault protects, what a local page or another program on the machine can and cannot do, the reverse-proxy caveats, the mail-link and clipboard hand-offs, what removal leaves behind) and how to report a vulnerability. `CONTRIBUTING.md`: how to add and verify a broker (the rules, the file format, how to read a privacy page and a form, what never to record), how to run the checks, and how changes are reviewed. The detailed status table moves out of the README into `.planning/STATE.md`.

## Runtime checklist

Exercise each through the real UI or the real server with screenshots or logs in `.evidence/m4/`.

| ID | Check | Part |
|---|---|---|
| A-R1 | Through `npm start`: six refused 50 MB cross-site posts to `/unlock` and `/dashboard` raise resident memory by no more than a few megabytes; a good restore still works; a 50 MB post to an ordinary address from the app's own origin is refused by the cap before it is read | A |
| A-R2 | `GET /dashboard/` and `GET //dashboard` with a foreign Host are refused with the security headers, not redirected; the same addresses from the app's own origin still reach the page | A |
| A-R3 | The full browser suite passes against the server started the new way, and the Docker job in CI passes with the image started the new way | A |
| A-R4 | Removing a person: the right first name with a wrong passphrase removes nothing; with the right passphrase it removes them; in a session unlocked with the recovery key it asks for that key | A |
| A-R5 | From a tab that has not noticed a switch, an in-app link never shows one person's content under another's name | A |
| A-R6 | With one person's name row damaged in the file, the other person's pages work and the header says a name cannot be read | A |
| A-R7 | A web-form request whose details changed after the guide was shown cannot be recorded as submitted until the page is reloaded | A |
| A-R8 | `registry:check` refuses an unverified file with a phone number in `origin`; a restored file asking for a higher scrypt cost is refused with a reason | A |
| A-R9 | The link check, run against a local server, reports "ok", "could not check" and "gone" correctly, fails only for "gone", and sends the honest User-Agent and no cookies | A |
| ALL | `npm run typecheck`, `lint`, `registry:check`, `test`, `build`, `e2e` pass under Node 24; the Node 24.15.0 job is in CI | A |
| B-R1 | On a fresh clone in an empty folder, following only the README's quick start reaches a running app and a prepared request (checked by the verifier, who is not the author but is not a stranger either) | B |

## Done when

Every checklist item passes with evidence, and the three documents describe the app as it is. The roadmap's own "done when" (someone other than the owner follows the README on a clean machine and sends a request without help) needs a real person and stays open until one does.

## Out of scope

Other countries' letters and regulators; SMTP or IMAP; AI; new or changed broker contact details; signing or publishing releases; a hosted demo; sending or lodging anything.

## Report back

About 300 words, then one table: checklist ID | result | evidence path | file:line of the code or test that covers it. List separately every deviation from this brief with its reason, anything you did not verify, any security or privacy concern, and every change in behaviour the owner's documents must describe (commands, environment variables, start-up refusals, new prompts).
