# M4 review and verification findings

Verifier and reviewer ran concurrently on `m4-ready-for-strangers` at e592d0f (2026-12-02). No Critical findings. One Important finding, in the documents; everything else Minor. Part A was built by two implementers: the first was cut off by a usage limit after eleven commits, and the second finished from where it stopped.

Suite at e592d0f, run by the verifier under Node 24.23: typecheck and lint clean, `registry:check` OK (72 brokers), 1,531 unit tests, build, 145 browser tests.

What held:
- **The front guard.** The verifier sent more than 150 raw-socket, curl and browser probes to `npm start`; the reviewer fed about 30 crafted raw requests to the front in-process. No request that should be refused reached the app: Host spellings (upper case, trailing dot, `::1`, `127.1`, `user@host`, empty, two Hosts, absolute-form request lines, HTTP/1.0 with no Host), Origin and `Sec-Fetch-Site` variants on 13 addresses, path tricks (the 50 MB cap applies to exactly `/setup/restore`; every other spelling gets 1 MB), `Content-Length` with `Transfer-Encoding`, a lying length, a smuggled second request, `Expect: 100-continue`, WebSocket and h2c upgrades. Six refused 50 MB cross-site posts changed resident memory by +0.0 MB (by +0.7 MB chunked). 1,000 connections held open did not stop a legitimate request.
- **A legitimate session through the front**: setup, onboarding, a request, the mail link, the `.eml`, the backup download (byte-equal to the live file), delete everything, restore, lock, Back, unlock; no outside request, no console error, the content security policy on every response.
- **A3 to A5**: removal with a wrong secret removes nothing; a damaged name row leaves the other person's pages working; a web form whose details changed is refused until reloaded; costlier key settings are refused; `registry:check` refused 11 hand-made bad files; the link check reported ok, 403, 404, 500, a redirect, a loop, a `.invalid` host and a cookie-setting redirect correctly, with its own User-Agent and no cookie or referrer.
- **B-R1, the quick start** (the verifier, who is not a stranger): a fresh clone to a prepared request in about 15 seconds of commands and 20 more in the browser, following only the README.

## Important

| ID | Source | Where | Problem | Resolution |
|---|---|---|---|---|
| I1 | Reviewer D1, verifier V1 | `README.md:30-31`, `SECURITY.md:144-145` | The documents listed the Docker foreign-Host check and the Node.js 24.15.0 job as checked in CI; both jobs were new in M4 and had never run | **Resolved**: both jobs passed on their first run on pull request 7 (2026-12-02), so the sentences are now true |

## Minor, fixed directly by the owner (copy and a few lines)

| Source | Where | Problem | Fix |
|---|---|---|---|
| Reviewer S1, D2 | `scripts/start.mjs` | A build that stopped part-way could leave Next.js's own `server.js` in place, and `npm start` would start the app without the front; the README said a half-finished build is never started | `npm start` refuses a `server.js` that is not the project's own, with "The production build is incomplete" |
| Reviewer S2, D3, D4; verifier V2 | `README.md`, `SECURITY.md` | `HOSTNAME` was presented as the way to change where the server listens, but `npm start` ignores it; and the server run by hand listens wherever a shell's exported `HOSTNAME` points (some Linux shells export the machine's name) | The documents now say `npm start` ignores it and use `--hostname`, and warn about running by hand |
| Verifier V3 | `README.md` | The data folder is in the project folder, not "the folder you ran the command from" | Corrected |
| Reviewer D5, verifier V6 | `README.md`, `SECURITY.md` | "Refused unread" is not true of a body without a stated length, which is held up to 1 MB first; a thousand such connections held about a gigabyte | The documents say so, under "Another program running as you" |
| Reviewer D6 | `SECURITY.md` | "Make a new recovery key" always needs the passphrase; the no-limit-on-tries list left out "Remove this person" | Corrected |
| Reviewer D7 | `SECURITY.md` | "Report a vulnerability" appears only when private vulnerability reporting is on; it is **off** for this repository (checked 2026-12-02) | `SECURITY.md` says what to do when the button is missing. Turning the setting on is the owner's to do |
| Reviewer D8 | `README.md` | "There is no way to reset a passphrase" read against setting a new one with the recovery key | Reworded |
| Verifier V4 | `SECURITY.md` | Node.js's own 400 and the framework's redirect for an address ending in `/.` carry no security headers | Stated; neither has content |
| Verifier V8 | `README.md` | The quick start did not mention npm's warnings about development tools, or a busy port | Added to "If it does not start" |

## Found by CI on pull request 7

The first CI run failed one browser test on Ubuntu (`e2e/unreadable-name.spec.ts`): the server logged "database is locked" while the test changed the file from another process. The app opened the file with no busy timeout, so any other program that briefly locked it (a backup tool, a sync client) would make a request fail. Fixed directly: the app's connection waits up to five seconds (`PRAGMA busy_timeout = 5000`), and the test's own connection does the same. The second run passed all four jobs.

## Minor (batch later)

| Where | Problem | Suggested milestone |
|---|---|---|
| `src/lib/security/front.ts:283-309`, `src/server/standalone.ts:91` | Nothing limits how many connections can hold a body without a stated length at once, each up to 1 MB until Node's 300-second request timeout. A program on the machine can make the server hold about a gigabyte | M5 (a connection limit and a shorter request timeout) |
| `src/server/standalone.ts:81-88` | TRACE gets a 500 with a stack trace in the log; a client that aborts a body within the cap logs "aborted … ECONNRESET" | M5 |
| `src/server/standalone.ts:52` | `PORT=abc` starts quietly on 3000 | M5 |
| `scripts/registry-links.mjs:66-77` | Plain `http:` to loopback, there for the tests, is allowed in the shipped script; a company's redirect to `http://localhost/` would make the runner ask its own loopback | M5 (behind a test-only option) |
| `scripts/next.mjs` | The Node.js floor is checked when the server starts, not when building: on an old Node.js the build can fail with another error first | M5 |
| `src/lib/registry/schema.ts:95` | An unverified entry's `origin` may still name a bare domain that is not in its `domains` | Accept |

## Not checked by anyone

Docker on a machine (CI only); the Node.js 24.15.0 job until it runs; browsers other than Chromium; Windows; a real mail app; the link check against the real registry (by design, until the workflow first runs on GitHub); the issue forms on GitHub. **The roadmap's "done when" for M4 needs someone other than the owner to follow the README on a clean machine and send a request. That has not happened.** The reviewer did not read the bodies of the browser specs, most unit-test bodies, and four page diffs.
