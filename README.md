# remove-me

A self-hosted tool for getting your personal information out of data brokers' hands: it prepares the right written request for each broker, you send it from your own mailbox, and it tracks who has answered.

> **Status: pre-alpha. A few paths work end to end; it is not ready to rely on.**
> Today you can start it, choose a passphrase, enter your details (names, addresses, phone numbers, email addresses) in a first-run wizard, and prepare a request to any of thirteen Australian entries in the broker registry: a letter by email or post asking the company to stop direct marketing, to give you access to what it holds or to correct it, or a guided walk through the company's own web form, for whichever of those the company's entry says it honours. You choose which of your details each request discloses, send it yourself, record that you did, and see when a reply is due. The letters' wording has been checked against the regulator's published text but not by a lawyer, and the app says so on each letter. Only those thirteen entries have been checked against the companies' own sites; 59 older US entries are listed as unverified names, hold no contact details and cannot be used.

## Where it is going

- **Runs on your own machine.** One install per household, a local database file, no cloud accounts, no sign-up.
- **Really encrypted.** A passphrase you choose protects everything stored. Lose the passphrase and the recovery key, and the data is gone.
- **You send the requests.** The app writes the letter for the law that applies to you and the broker; it goes out from your own email address so replies come to you.
- **It keeps track.** Due dates, follow-ups, and what to send the regulator when a broker ignores you.
- **A broker registry anyone can check.** One data file per broker, each contact detail traced to the broker's own privacy page with the date it was verified.

The first country supported will be Australia. Australian law gives no general right to have data deleted, so the requests there ask brokers to stop using and disclosing your data for direct marketing, to name where they got it, and to give you access to or correct what they hold. The app will say plainly what each request can and cannot achieve.

Milestones are in [.planning/ROADMAP.md](.planning/ROADMAP.md).

## What exists today

| Part | State |
|---|---|
| Local storage | Working and tested: one SQLite file in the data directory, created when you set a passphrase |
| Passphrase vault | Working and tested: passphrase and one-time recovery key, lock, auto-lock after 15 idle minutes (the key is dropped at the limit even if no request arrives), encrypted rows bound to their place in the database. If the setup page is reloaded before you confirm that you saved the recovery key, it says so and offers to delete the still-empty vault and start again. Typing in the letter editor, the wizard or a profile card counts as activity; an open tab that cannot reach the app hides its content and waits instead of throwing away what you typed |
| Local-only access | The server listens on 127.0.0.1, refuses requests addressed to any other host name, and refuses state-changing requests from another site, another port or another scheme. Every response carries a content security policy (scripts need a per-response nonce; no framing), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. Styles still allow inline, because the interface libraries need it |
| Profile | Working and tested. A first-run wizard (`/onboarding`) collects first, middle and last name, up to 5 former names, country and state or territory, up to 5 addresses (Australian state and four-digit postcode checked; any other country as free text), up to 3 phone numbers (stored in international form, for example `+61491570156`) and up to 3 email addresses, one of them the mailbox brokers reply to. Nothing is stored until "Save profile". `/profile` then edits each section on its own. All of it is stored encrypted, as is every letter. Your country and state, how many of each detail you have, which brokers you wrote to, the dates and the reference codes are **not** encrypted in the database file. Only Australia can be chosen as the country you live in |
| Broker registry | 72 files in `registry/brokers/`, checked by `npm run registry:check` (schema, file named after its slug, no slug used twice, no domain used twice within one country; also run in CI). One domain may appear in entries for different countries, because a company's contact details differ by country. **Thirteen are verified**, all Australian, each with its source page, the date it was read and how. Between them they give email addresses, postal addresses (some outside Australia) and web forms; six honour a correction request; only Experian's form has its fields recorded, and that list came from an automated fetch of its page, not from a person reading the form. **59 are unverified**: the companies of the project's original US list, never checked against any company's site. An unverified entry holds a name, a site, a category and a country and nothing else. The schema refuses a channel, a note or any other detail on it, so no unchecked contact detail is in the repository. The Brokers page lists only verified entries for the country your profile says you live in. The unverified ones sit behind "Show unverified entries (59)", each as a name, country, site and category, with no way to prepare anything. A verified entry may also say which details the broker needs and how long it says it takes |
| Requests | Three kinds, each offered only where the broker's entry says it honours it: stop direct marketing and name the source (Australian Privacy Principle 7), access (APP 12) and correction (APP 13). Every kind an entry lists can be prepared by every channel the entry gives: a letter by email or post, or the broker's own web form. For example, LiveRamp Australia (a form only) takes all three through its form, White Pages Australia (Thryv) takes access and correction by email, and Acxiom Australia takes stop-marketing and access by post or through its form. The registry records what an entry honours, not which channel takes which kind, so the app cannot promise that a company's form has an option for every kind. Before a request is drafted you choose the kind, the channel and which details it discloses: your first and last name and contact email always, and each address, phone number, other email address and former name only if you tick it (a middle name is never included). A correction needs your own text of what is wrong: it goes into the letter, or for a web form is kept (encrypted) for you to copy into the form. The request records what was chosen. Preparing the same broker and kind again opens the existing draft; a draft can be discarded. Letter wording was checked against the OAIC's published text of APP 7, 12 and 13 on 1 December 2026 and has not been reviewed by a lawyer; once you change a letter's body the app says so instead of repeating that it was checked. Tests that pin wording and behaviour also use a made-up broker in `test-fixtures/` |
| Sending | You send it yourself; the app never contacts a broker. For a letter: "Copy letter"; for email also "Download .eml" (an unsent message built in your browser, which mail apps should open as a draft: checked for its headers and content, **not** opened in a real mail app) and "Open in mail app". That button is a `mailto:` link that always carries the broker's address and the subject. It carries the letter too only while the whole encoded link is at most 1,800 characters, because mail apps cut longer links short. **The three letters as written are all longer than that**, so for them a line under the button says beforehand that the letter will be copied; pressing it copies the letter to the clipboard and then opens your mail app with the address and subject, for you to paste the letter in. If the copy fails it says so and does not open the mail app. In tests the link is read and a press on it recorded and stopped; it has **not** been followed into a real mail app. For a web form: the app shows the form's link, says in plain words what the request is for (with your correction text and a Copy button when it is a correction) and, beside each field the registry records, the detail you chose for it with a Copy button; you fill in and submit the form on the broker's site. Either way you then record the date, which may not be in the future or more than a year back. The date on a letter and the default sent date come from your browser, so a server in another time zone does not date them a day off |
| Tracking | The dashboard shows each request's kind, state, sent date and due date (30 days), and marks it overdue after that. "Overdue" is still worked out with the server's date, so in a container running in UTC it can appear up to a day late. Replies, follow-ups and complaints are not built (milestone M3) |
| Backup and removal | "Download backup" gives a copy of the (encrypted) database file; "Delete everything" removes it. Restoring a backup from inside the app is not built: stop the app and put the file back by hand |
| Health check | `GET /healthz` answers 200 `{"status":"ok"}` only when the data directory can be written, SQLite can create and read a database there and the registry files load; otherwise 503. It needs no session and says nothing about the vault |
| Docker image | `Dockerfile` and `compose.yaml`. The CI job builds the image, runs it as a non-root user and checks `/healthz` (so: a writable `/data`, SQLite and the registry inside the container). That job has not run since it was changed to do so, and the full flow has **not** been driven inside a container, so treat Docker as untested for real use |

## Run it

Requires Node.js 24.15 or later (the app uses Node's built-in SQLite). No environment variables or accounts are needed.

```bash
npm install
npm run dev                       # development server
npm run build && npm start        # or: the production build
```

Open http://localhost:3000. The server listens on this machine only (127.0.0.1).

With Docker (untested so far, see the table above):

```bash
docker compose up --build
```

The container is published on `127.0.0.1:3000` and keeps its data in the volume `remove-me-data`.

Data is kept in `./data` unless `REMOVE_ME_DATA_DIR` names another directory. Start the production build with `npm start`, not with `node .next/standalone/server.js`: the script keeps the data directory outside the build folder, and the server refuses to start if the data directory would sit inside it. There is no way to reset a passphrase: without it or the recovery key, the data cannot be read.

| Variable | Purpose | Default |
|---|---|---|
| `REMOVE_ME_DATA_DIR` | Directory for the database file | `./data` |
| `REMOVE_ME_ALLOWED_HOSTS` | Extra host names the server answers to, comma-separated, each optionally with a port (`nas.home.arpa`, `nas.home.arpa:8443`). An entry that can never match (a URL, a path, a wildcard) is reported when the server starts. Traffic is plain http, so only use this on a network you trust. Behind a reverse proxy that adds TLS, the proxy must send `X-Forwarded-Proto: https`, or saving anything is refused | none (loopback names only) |
| `REMOVE_ME_IDLE_LOCK_SECONDS` | Idle time before the vault locks itself | `900` |

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm run registry:check   # every registry file against its schema; no slug used twice, no domain twice in one country
npm test            # unit tests (Vitest)
npm run build       # production build
npm run e2e         # builds, then end-to-end tests in Chromium (first: npx playwright install chromium)
```

## Layout

```
src/app/            pages (Next.js App Router)
src/components/     UI components (shadcn/ui, onboarding wizard, profile cards, vault watch, brokers)
src/proxy.ts        Host and Origin check on every request, and the security headers on every response
src/instrumentation.ts   checks made once when the server starts
src/lib/db/         SQLite adapter, schema migrations, repositories, backup
src/lib/vault/      passphrase vault: setup, unlock, lock, sessions, sealing
src/lib/crypto/     AES-256-GCM encryption, with tests
src/lib/security/   the Host and Origin rules and the response headers used by the proxy
src/lib/profile/    the shapes of a person's details, phone and address formatting
src/lib/validation/ the rules for those details, shared by the forms and the server
src/lib/registry/   loads and checks the registry files and serves brokers from them; keeps a copy of their names in the database
src/lib/requests/   letter templates, reference codes, preparing a request, mail hand-offs, due dates
registry/           one file per broker, one rule pack per legal regime
test-fixtures/      a made-up broker for tests only (not a real company, never shipped)
scripts/            build and start helpers, and the registry check
Dockerfile, compose.yaml   container packaging (not yet verified)
e2e/                end-to-end tests (Playwright)
extras/             parked modules, outside the build (see extras/README.md)
.planning/          project brief, roadmap and current state
```

## History

The first version was designed as a multi-user cloud app (Supabase, Inngest, Resend, headless form filling). It was never run end to end, its submission paths could not work, and its encryption key was derived from data stored next to the ciphertext. That design is preserved at the git tag `pre-local-first`.

## Not legal advice

Nothing in this project is legal advice. The request wording follows the regulator's published text and guidance but has not been reviewed by a lawyer, and it may not fit your situation.

## Licence

[MIT](LICENSE).
