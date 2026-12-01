# remove-me

A self-hosted tool for getting your personal information out of data brokers' hands: it prepares the right written request for each broker, you send it from your own mailbox, and it tracks who has answered.

> **Status: pre-alpha. A few paths work end to end; it is not ready to rely on.**
> Today you can start it, choose a passphrase, enter your details (names, addresses, phone numbers, email addresses) in a first-run wizard, and prepare a request to any of thirteen Australian entries in the broker registry: a letter by email or post asking the company to stop direct marketing, to give you access to what it holds or to correct it, or a guided walk through the company's own web form, for whichever of those the company's entry says it honours. You choose which of your details each request discloses, send it yourself and record that you did. After that the app follows the request: you record what the company answered, it tells you when a reply is overdue, writes the complaint to send to the company, and a month after that lays out what the regulator's own complaint form asks for. It sends and lodges nothing itself. You can change your passphrase, replace your recovery key, download a backup of the encrypted database file and restore it on an install that has no vault. The letters' wording has been checked against the regulator's published text but not by a lawyer; above a complaint the app says which published template its wording is based on and that it is not legal advice. Only those thirteen entries have been checked against the companies' own sites; 59 older US entries are listed as unverified names, hold no contact details and cannot be used. **This branch was verified and reviewed once; the fixes for the five problems that found have not yet been re-checked by anyone else.**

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
| Passphrase vault | Working and tested: passphrase and one-time recovery key, lock, auto-lock after 15 idle minutes (the key is dropped at the limit even if no request arrives), encrypted rows bound to their place in the database. If the setup page is reloaded before you confirm that you saved the recovery key, it says so and offers to delete the still-empty vault and start again. **Change passphrase** (Settings; tested in the browser, verified and reviewed once) asks for the current passphrase and the new one twice: the old one stops working, the recovery key keeps working, you stay unlocked, and nothing stored is rewritten. It needs the current passphrase, so if you have forgotten it and got in with the recovery key you cannot set a new one yet. **Make a new recovery key** (Settings; same status) asks for the passphrase and shows the new key once; the old key stops working. Until you confirm that a recovery key is saved, every screen says "Your recovery key was not saved", after a lock or a restart too, with a button to make a new one. Typing in the letter editor, the wizard or a profile card counts as activity; an open tab that cannot reach the app hides its content and waits instead of throwing away what you typed |
| Local-only access | The server listens on 127.0.0.1, refuses requests addressed to any other host name, and refuses state-changing requests from another site, another port or another scheme. Every response carries a content security policy (scripts need a per-response nonce; no framing), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. Styles still allow inline, because the toast library needs it. The upload of a backup file, which has no session to check, sits behind the same refusal of other sites and ports |
| Profile | Working and tested. A first-run wizard (`/onboarding`) collects first, middle and last name, up to 5 former names, country and state or territory, up to 5 addresses (Australian state and four-digit postcode checked; any other country as free text), up to 3 phone numbers (stored in international form, for example `+61491570156`) and up to 3 email addresses, one of them the mailbox brokers reply to. The first screen's boxes switch on once the page has finished loading, so a name typed in that first instant is not lost. Nothing is stored until "Save profile". `/profile` then edits each section on its own. All of it is stored encrypted, as is every letter. Your country and state, how many of each detail you have, which brokers you wrote to, what kind of request each is and where it stands, the kind and date of each thing recorded about it (sent, acknowledged, refused, complaint sent and so on), the dates and the reference codes are **not** encrypted in the database file. Letters, complaints, notes, your reasons and the outcome you want are. Only Australia can be chosen as the country you live in |
| Broker registry | 72 files in `registry/brokers/`, checked by `npm run registry:check` (schema, file named after its slug, no slug used twice, no domain used twice within one country; also run in CI). One domain may appear in entries for different countries, because a company's contact details differ by country. **Thirteen are verified**, all Australian, each with its source page, the date it was read and how. Between them they give email addresses, postal addresses (some outside Australia) and web forms; six honour a correction request; only Experian's form has its fields recorded, and that list came from an automated fetch of its page, not from a person reading the form. **59 are unverified**: the companies of the project's original US list, never checked against any company's site. An unverified entry holds a name, a site, a category and a country and nothing else. The schema refuses a channel, a note or any other detail on it, so no unchecked contact detail is in the repository. The Brokers page lists only verified entries for the country your profile says you live in. The unverified ones sit behind "Show unverified entries (59)", each as a name, country, site and category, with no way to prepare anything. A verified entry may also say which details the broker needs and how long it says it takes |
| Requests | Three kinds, each offered only where the broker's entry says it honours it: stop direct marketing and name the source (Australian Privacy Principle 7), access (APP 12) and correction (APP 13). Every kind an entry lists can be prepared by every channel the entry gives: a letter by email or post, or the broker's own web form (offered in that order: email, the form, post). The prepare screen shows the limits the entry records. For example, LiveRamp Australia (a form only) takes all three through its form, White Pages Australia (Thryv) takes access and correction by email, and Acxiom Australia takes stop-marketing and access by post or through its form. The registry records what an entry honours, not which channel takes which kind, so the app cannot promise that a company's form has an option for every kind. Before a request is drafted you choose the kind, the channel and which details it discloses: your first and last name and contact email always, and each address, phone number, other email address and former name only if you tick it (a middle name is never included). A correction needs your own text of what is wrong: it goes into the letter, or for a web form is kept (encrypted) for you to copy into the form. The request records what was chosen, and a letter is stored with the list of details it carries. If you change your profile after a letter was written and before you send it, the draft says so and shows both sets of details: you can send the letter as it is, or have it written again with your current details (which loses any wording you changed, and says so first). Preparing the same broker and kind again opens the existing draft; a draft can be discarded. Letter wording was checked against the OAIC's published text of APP 7, 12 and 13 on 1 December 2026 and has not been reviewed by a lawyer; once you change a letter's body the app says so instead of repeating that it was checked. Tests that pin wording and behaviour also use a made-up broker in `test-fixtures/` |
| Sending | You send it yourself; the app never contacts a broker. For a letter: "Copy letter"; for email also "Download .eml" (an unsent message built in your browser, which mail apps should open as a draft: checked for its headers and content, **not** opened in a real mail app) and "Open in mail app". That button is a `mailto:` link that always carries the broker's address, and the subject unless the subject alone would make the link too long. It carries the letter too only while the whole encoded link is at most 1,800 characters, because mail apps cut longer links short. **The three letters as written are all longer than that**, so for them a line under the button says beforehand that the letter will be copied; pressing it copies the letter to the clipboard and then opens your mail app with the address and subject, for you to paste the letter in. If the copy fails it says so and does not open the mail app. In tests the link is read and a press on it recorded and stopped; it has **not** been followed into a real mail app. For a web form: the app shows the form's link, says in plain words what the request is for (with your correction text and a Copy button when it is a correction) and, beside each field the registry records, the detail you chose for it with a Copy button (the form's email field always gets your contact email; phone numbers are in international form, as in letters); you fill in and submit the form on the broker's site. A letter with nothing to read in it (spaces, or only invisible characters) cannot be saved or recorded as sent. Either way you then record the date, which may not be in the future or more than a year back. The date on a letter and the default sent date come from your browser, so a server in another time zone does not date them a day off |
| Tracking | Working and tested in the browser; verified and reviewed once, and **the fixes made since have not been re-checked independently**. On a request you have sent you record what happened, each with a date and an optional note (stored encrypted): they acknowledged it, they asked you for something (and you dealt with it), they say it is done, they refused, or you close it. The server allows only the moves that make sense (nothing leaves "completed" or "closed"; a draft takes no reply), and the request's page shows every event in order. Dates run forward: nothing can be dated before the latest thing already recorded on the request (the same day is fine). "Correct the sent date" works while nothing later is recorded. A sent request keeps a sealed copy of the details it disclosed, so changing your profile does not change what the request says it gave the company. For a letter that copy is the list of details the letter was written with, so it says what the letter carried even if you changed your profile before sending it; for a web form it is your details on the day you recorded the form as submitted (requests sent before this was added say that they show your details as they are now). A draft whose address no longer matches the registry shows both with "Use the current details"; a draft for a company that is no longer a verified entry cannot be recorded as sent. The dashboard counts drafts, waiting, "needs you" and finished, and lists what needs your attention, most urgent first: they asked for something; overdue or refused (prepare a complaint); complaint overdue (prepare the regulator's complaint); drafts. "Overdue" is worked out in your browser with your device's date |
| Complaints | Working and tested in the browser; verified and reviewed once, and **the fixes made since have not been re-checked independently**. For a request that is overdue (30 days) or was refused, "Prepare a complaint to {company}" writes a complaint letter that is kept, encrypted, with the same request. It goes to the same recipient by the same channel as the request; for a request made through a web form it goes to the entry's email address, or else its postal address, and if the entry has neither the app says so and points to the company's privacy policy. It discloses exactly what the request disclosed. If the company has responded (a refusal, or an acknowledgement and then silence) you must say why that does not resolve your request, and the letter carries your words. It has the letter's tools (edit, copy, "Open in mail app", `.eml`) and "I've sent the complaint", which starts a second 30 days; the request's state does not change. The complaint cannot be dated before the request was overdue (or, for a refused request, before the refusal). A complaint that says no response came cannot be recorded as sent once you have recorded a reply: its page says a reply was recorded after it was written and offers to discard it and prepare a new one. Above the complaint the app says "This wording is based on the privacy complaint template the OAIC publishes (read on 1 December 2026). It is not legal advice.", with a link to the OAIC's page, and "You have changed the wording" once you edit it. **The complaint's wording is the project brief's. The project's owner read the OAIC's page on 1 December 2026 and wrote the wording from the privacy complaint template that page carries: it is based on that template and is not a copy of it. It has not been checked against the legislation or reviewed by a lawyer.** When the complaint's 30 days have passed, or the company refused it (a refusal dated on or after the complaint), "Prepare your OAIC complaint" opens a page of text under each thing the OAIC says a complaint must include (your name; contact details; the organisation; what happened and when, built from the timeline; your complaint and its response; reference numbers; action taken; the outcome you want, which you can change; the ABN, for you to add), each with a Copy button, plus "Copy everything", a text file made in your browser and a link to the OAIC's own form. The app lodges nothing: you paste and lodge it yourself, then record the date, and the request becomes "escalated". Before then that page does not exist. The OAIC's form and pages have **not** been opened by any test, and nobody has compared the headings with the live form |
| Other things you can do | A page of one-off actions for the country you live in, from the rule pack, each with its link, the page it was read from and the date. Australia has one: the Do Not Call Register. You can note the day you did it (stored encrypted). The app only links there |
| Backup and removal | "Download backup" gives a copy of the (encrypted) database file; "Delete everything" removes it. **Restore** (tested in the browser; verified and reviewed once, and **the fix made since has not been re-checked independently**): the first screen of an install with no vault offers "Restore from a backup file". The file is checked before it becomes the vault (at most 50 MB; a SQLite file of exactly the size its own header gives, so a backup that lost part of its end or had anything added is refused; exactly the tables, indexes and trigger this app makes, at a version this build knows; passing the database's own integrity check; a usable key record) and a file that fails is refused with the reason and nothing is written. A restored vault is locked and opens with the passphrase, or recovery key, it had when the backup was made; changing either later does not change backups you already have. A backup is never restored over an existing vault: use "Delete everything" first. Tried on macOS in Chromium only |
| Health check | `GET /healthz` answers 200 `{"status":"ok"}` only when the data directory can be written, SQLite can create and read a database there and the registry files load; otherwise 503. It needs no session and says nothing about the vault. The checks run at most once in 30 seconds; requests in between get the last result |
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
src/lib/db/         SQLite adapter, schema migrations, repositories, backup and restore
src/lib/vault/      passphrase vault: setup, unlock, lock, sessions, sealing, changing the passphrase and the recovery key
src/lib/crypto/     AES-256-GCM encryption, with tests
src/lib/security/   the Host and Origin rules and the response headers used by the proxy
src/lib/profile/    the shapes of a person's details, phone and address formatting
src/lib/validation/ the rules for those details, shared by the forms and the server
src/lib/registry/   loads and checks the registry files and serves brokers from them; keeps a copy of their names in the database
src/lib/requests/   letter and complaint templates, reference codes, preparing a request, mail hand-offs, due dates,
                    replies and the rules for what can follow what, the complaint to the organisation, the regulator's form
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
