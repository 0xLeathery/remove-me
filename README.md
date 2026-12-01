# remove-me

A self-hosted tool for getting your personal information out of data brokers' hands: it prepares the right written request for each broker, you send it from your own mailbox, and it tracks who has answered.

> **Status: pre-alpha. It does not do anything useful yet.**
> The project is being rebuilt as a local-first app. Today you can start it and click through a preview of the profile wizard and an unverified broker list. Nothing is saved and nothing can be sent.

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
| Profile wizard and profile screens | Preview only: US address format, nothing stored |
| Broker list | 59 US people-search sites from the original seed data, unverified |
| Encryption primitives (AES-256-GCM) | Working and tested; not yet connected to storage |
| Local storage, passphrase vault | Not built (milestone M1) |
| Request letters, registry, tracking | Not built (milestones M2 and M3) |
| Docker image | Not built (milestone M1) |

## Run it

Requires Node.js 24.15 or later (the app uses Node's built-in SQLite). No environment variables or accounts are needed.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # unit tests (Vitest)
npm run build       # production build
```

## Layout

```
src/app/            pages (Next.js App Router)
src/components/     UI components (shadcn/ui, wizard, profile, brokers)
src/lib/crypto/     AES-256-GCM encryption and key derivation, with tests
src/lib/brokers/    broker types and the original seed list
src/lib/profile/    profile save/load placeholders until local storage exists
extras/             parked modules, outside the build (see extras/README.md)
.planning/          project brief, roadmap and current state
```

## History

The first version was designed as a multi-user cloud app (Supabase, Inngest, Resend, headless form filling). It was never run end to end, its submission paths could not work, and its encryption key was derived from data stored next to the ciphertext. That design is preserved at the git tag `pre-local-first`.

## Not legal advice

Nothing in this project is legal advice. Request wording is drawn from regulators' published guidance and may not fit your situation.

## Licence

No licence has been chosen yet. Until one is added, all rights are reserved.
