# remove-me

A self-hosted tool for getting your personal information out of data brokers' hands: it prepares the right written request for each broker, you send it from your own mailbox, and it tracks who has answered.

> **Status: pre-alpha. It does not do anything useful yet.**
> The project is being rebuilt as a local-first app. Today you can start it, choose a passphrase, save a recovery key, and lock and unlock an encrypted local vault. The screens behind the vault are still empty: no profile can be saved and nothing can be sent.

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
| Passphrase vault | Working and tested: passphrase and one-time recovery key, lock, auto-lock after 15 idle minutes, encrypted rows bound to their place in the database |
| Local-only access | The server listens on 127.0.0.1, refuses requests addressed to any other host name, and refuses state-changing requests that come from another site |
| Profile, brokers, requests, dashboard, settings | Empty placeholder screens behind the vault (milestone M1, in progress) |
| Profile wizard and profile cards | Components kept for milestone M2; not shown anywhere |
| Broker list | The original 59 unverified US entries are no longer shown; a verified registry replaces them (milestones M1 and M2) |
| Request letters, tracking | Not built (milestones M1 to M3) |
| Docker image | Not built (milestone M1) |

## Run it

Requires Node.js 24.15 or later (the app uses Node's built-in SQLite). No environment variables or accounts are needed.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The server listens on this machine only (127.0.0.1).

Data is kept in `./data` unless `REMOVE_ME_DATA_DIR` names another directory. There is no way to reset a passphrase: without it or the recovery key, the data cannot be read.

| Variable | Purpose | Default |
|---|---|---|
| `REMOVE_ME_DATA_DIR` | Directory for the database file | `./data` |
| `REMOVE_ME_ALLOWED_HOSTS` | Extra host names the server answers to, comma-separated. Traffic is plain http, so only use this on a network you trust | none (loopback names only) |
| `REMOVE_ME_IDLE_LOCK_SECONDS` | Idle time before the vault locks itself | `900` |

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # unit tests (Vitest)
npm run build       # production build
npm run e2e         # builds, then end-to-end tests in Chromium (first: npx playwright install chromium)
```

## Layout

```
src/app/            pages (Next.js App Router)
src/components/     UI components (shadcn/ui, wizard, profile, brokers)
src/proxy.ts        Host and Origin check on every request
src/lib/db/         SQLite adapter, schema migrations
src/lib/vault/      passphrase vault: setup, unlock, lock, sessions, sealing
src/lib/crypto/     AES-256-GCM encryption, with tests
src/lib/security/   the Host and Origin rules used by the proxy
src/lib/brokers/    broker types and the original seed list (unused for now)
e2e/                end-to-end tests (Playwright)
extras/             parked modules, outside the build (see extras/README.md)
.planning/          project brief, roadmap and current state
```

## History

The first version was designed as a multi-user cloud app (Supabase, Inngest, Resend, headless form filling). It was never run end to end, its submission paths could not work, and its encryption key was derived from data stored next to the ciphertext. That design is preserved at the git tag `pre-local-first`.

## Not legal advice

Nothing in this project is legal advice. Request wording is drawn from regulators' published guidance and may not fit your situation.

## Licence

No licence has been chosen yet. Until one is added, all rights are reserved.
