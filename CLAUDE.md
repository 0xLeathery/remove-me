# remove-me

Category: client

Self-hosted, local-first tool that helps a household send privacy requests to data brokers from their own mailbox and track the replies. First users are in Australia. Direction and milestones: `.planning/PROJECT.md` and `.planning/ROADMAP.md`.

## Commands

```bash
npm run dev         # start the app on localhost
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest (unit tests)
npm run registry:check  # validate every file in registry/
npm run build       # production build
npm run e2e         # build, start on a spare port, run Playwright tests
```

Node 24.15 or later is required. Where the default Node is older, prefix commands with `mise exec node@24 --`.

## Rules for this project

- Never send anything to a real broker during development. Tests use a fake persona and inspect generated text. Real requests leave only from the user's own mail client.
- Never present an Australian request as a "deletion": Australian law gives no general right to erasure. The letters are APP 7 (stop marketing use and disclosure, name the source), APP 12 (access) and APP 13 (correction).
- Registry entries (`registry/`) ship only with a contact detail checked against the broker's own privacy page, a `source_url` and a `last_verified` date. Do not invent contact addresses.
- Personal data is stored only inside the encrypted vault. No personal data in logs, localStorage, URLs or third-party requests.
- No cloud accounts in the core: no hosted database, job service, mail API or required AI key.
- `extras/` holds parked modules (AI page analysis, scraping, form automation). They are outside the build; do not import them from `src/`.
- The tag `pre-local-first` is the last commit of the original Supabase design.
