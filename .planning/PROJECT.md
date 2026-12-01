# remove-me

## What this is

A self-hosted, local-first tool that helps a household get their personal information out of data brokers' hands. It prepares the right written request for each broker, the user sends it from their own mailbox, and the app tracks replies, deadlines, follow-ups and regulator escalation.

## Who it is for

Strangers who clone the repository and run it for themselves and their household. The first users are in Australia; other countries follow through the registry and rule packs, not through code changes.

## Outcome that defines success

A stranger in Australia clones the repo, runs one command, and within ten minutes sends a correctly worded, correctly addressed privacy request from their own mailbox. A month later the app tells them who has not answered and hands them the follow-up or the regulator complaint.

## Decisions

Made on 2026-12-01 after an audit of the original code (see "Why the direction changed").

| Decision | Choice | Reason |
|---|---|---|
| Audience | Self-hosters, one install per household | Owner's choice |
| First region | Australia, then elsewhere | Owner's choice; the original 59 brokers were all US people-search sites |
| Runtime | Local-first: local database file, passphrase vault, no cloud accounts, one command to start | A privacy tool should not need five cloud services holding the user's identity |
| Removal approach | Email-first from the user's own mailbox, plus guided web forms | Replies reach the user; no anti-bot arms race; fits Australian law |
| Automation | Headless form filling and CAPTCHA solving dropped from the core; may return per broker, opt-in | Fragile, and the original implementation could not work |
| Identity documents | Not stored | Highest-risk data; if a broker demands ID the user attaches it in their own mail client |
| AI | Not in the core; optional helper later | The core flow must work with no API key |
| Legal request generation | In scope (reverses the original brief) | It is the product |
| Process | Client-work rules (see `CLAUDE.md`) | Real personal data, real requests to third parties |

## Constraints

- **Australia has no general right to erasure.** The draft Tranche 2 reforms (exposure draft, 31 Aug 2026) limit erasure to very large platforms. The levers are APP 7 (stop using or disclosing for direct marketing, name the source), APP 12 (access) and APP 13 (correction), with escalation to the OAIC. Never call an Australian request a "deletion".
- **No invented contact details.** A registry entry is sendable only when its contact detail has been checked against the broker's own privacy page and recorded with a source URL and date.
- **Not legal advice.** Letter wording comes from regulators' published guidance and carries that notice.
- **No personal data outside the vault:** not in logs, localStorage, URLs or third-party requests.
- **127.0.0.1 is not a security boundary.** Unlock is tied to a browser session cookie, with Host and Origin checks. LAN access is unsupported in v1.

## Why the direction changed

The original design (archived in `.planning/archive/v0-cloud/`, code at tag `pre-local-first`) was a multi-user cloud app. It was marked "5 of 8 phases complete" but had never been installed or run. An audit found:

- The UI stopped after the profile step; nothing called the analysis or submission routes; there was no dashboard.
- No submission path could reach a broker: missing columns and tables, a hard-coded `user@example.com` requester, form selectors the AI schema never produced, replies routed to a domain nothing received.
- The encryption key was derived from the user ID with a salt stored in the same row, so it protected nothing.
- Onboarding rejected non-US addresses and phone numbers.
- Running it needed Supabase, Inngest, Resend, 2captcha, Serper and an AI key.

## Open items for the owner

- **Licence.** None chosen; all rights reserved until one is. Needed before strangers can use or contribute (M4 at the latest). Suggested default MIT; AGPL-3.0 if closed hosted forks should be prevented.
- **Name.** The repo and UI say `remove-me`; the original brief said DataBrokerRemover.
- **Legal review** of Australian letter wording, "reasonable period" deadlines and the OAIC complaint precondition against primary text (M2).

## Sources for the Australian position

- OAIC, APP Guidelines chapter 7: https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-7-app-7-direct-marketing
- OAIC, direct marketing guidance: https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/direct-marketing
- Draft Tranche 2 reforms: https://www.minterellison.com/articles/draft-tranche-2-privacy-reforms-what-they-mean-for-businesses
- CHOICE data-broking investigation: https://www.choice.com.au/consumers-and-data/data-collection-and-use/who-has-your-data/articles/data-broking-investigation
