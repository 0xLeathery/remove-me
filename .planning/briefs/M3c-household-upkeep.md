# M3c brief: household and upkeep

Branch `m3c-household-upkeep`, stacked on `m3-tracking-escalation`. Two implementers, one after the other: Part A (the gaps the M3 review left, and two registry-schema additions), then Part B (several people in one vault, and reminders to check a broker again). Read `CLAUDE.md` first; its rules are binding. The reasons behind Part A are in `.planning/reviews/M3-findings.md` and `M2-findings.md`.

## Goal

One install serves a household: each person has their own profile and requests inside the same vault. The gaps the M3 review recorded as Minor are closed, so that what the app says a letter disclosed is always what the letter carried.

## Part A: upkeep (first implementer)

### A1. The record always matches the letter
- Saving a draft and marking it sent (letters, web forms and complaints) go through the same optimistic write as replies: a row whose state or timestamp changed since the page read it is refused, and the page says the request was changed elsewhere and offers to reload. A second tab holding older wording can therefore neither save nor send it.
- When a letter is marked sent, the record of what it disclosed keeps only the details whose value still appears in the text being sent (compare after collapsing white space, case-insensitively; an address matches when each of its lines appears). A detail the person removed by hand is dropped from the record, and so from any later complaint. The name and contact email are held to the same rule.
- Only a "no response" complaint goes stale today. A complaint that answers a reply must also go stale when a later reply is recorded. A stale complaint does not show "I've sent the complaint".
- A complaint for an email or post request checks its recipient against the registry the way a draft request does (the notice with both values and "Use the current details"; blocked when the broker is no longer verified or no longer gives that channel).

### A2. Typing before the page is ready
- The letter editor, the complaint editor, the reply form, the outcome box on the OAIC page and every other script-filled form keep their boxes disabled until the page's scripts have loaded, as the wizard does since M3. Put the mechanism in one shared component and use it everywhere, the wizard included. The disabled group has an accessible name, and with scripts off the page says that the app needs JavaScript.

### A3. Vault and restore
- Someone who unlocked with the recovery key can set a new passphrase without the current one. The session records how it was unlocked; "Change passphrase" asks for the recovery key again in that case, re-wraps the passphrase copy of the data key, and leaves the recovery copy untouched. The same care as B1 of M3: one transaction, the new wrap proven to open before commit, never a state where no secret opens the vault.
- Settings says plainly that changing the passphrase does not change old backups: a backup made earlier still opens with the passphrase it was made under.
- Restore without the 51 MB body limit on every route. Take `/setup/restore` out of the proxy's matcher, apply the Host and Origin guard inside the route with the same functions, read the body as a stream with the 50 MB cap enforced as it arrives, and put the global body limit back to the default. Show with a measurement that a refused cross-site 50 MB post to any route no longer makes the server hold it (the M3 verifier measured about 55 MB per post).
- An upload that breaks off is handled by the route (no uncaught error in the log). A header with no usable size is reported as not being a backup, not as "part of it is missing". The backup download carries its length.
- After a restore, and always, the app's own connection to the vault file opens with defensive settings (`trusted_schema` off, defensive mode on where the runtime has it), and the start-up check fails clearly on a runtime that lacks what is needed.
- A request whose sealed value cannot be opened shows a page saying that this one request cannot be read (and that the rest of the vault is unaffected), not a bare error page.

### A4. Smaller items
- The one-off-actions record is written in a transaction, and the README's list of what is not encrypted says that the row's existence and date are visible.
- The rule pack names its dispute-schemes link in its own field instead of taking the last source page.
- Tests: version 1 and version 2 backups that hold a profile and a request restore and migrate; a passphrase change racing a new recovery key; the odd-page-size restore test made independent of the backup's length.
- The e2e fixture server goes through `scripts/start.mjs` again if that can be done without putting the fixture in the build output; otherwise say why not.

### A5. Registry schema (data comes later, from the owner)
- A web-form or other channel may carry `kinds`: the subset of the entry's `honours` that this channel takes. Absent means every honoured kind, as now. `registry:check` refuses a `kinds` value not in `honours`, and an entry where some honoured kind is taken by no channel. The prepare form and the server offer a channel only for the kinds it takes.
- A web form may carry `form_note`: one sentence about the form that the guided page shows (for example that the form asks which right is being exercised). Plain text, no links.
- **Do not add or change any broker's contact details or add `kinds`, `form_fields` or `form_note` to any shipped entry.** The owner is reading the companies' forms and will add that data afterwards.

## Part B: household (second implementer)

### B1. Several people in one vault
- Remove the one-profile assumption. A vault holds up to 8 profiles. "Add a person" runs the onboarding wizard for a new profile. Each profile has its own details, country, requests, complaints and one-off actions, as the tables already allow (`profile_id`).
- One profile is active at a time for the browser session. The header shows whose profile is active (first name) and switches between them. The choice is kept in the server's session state, never in a URL, a cookie value that names the person, or browser storage. After unlock the first profile created is active.
- Every page and server action is scoped to the active profile and enforced on the server: a request, complaint, OAIC page or one-off action of another profile answers 404 when addressed directly, and no action can read or change another profile's rows by sending its ID.
- The dashboard has "Everyone" as well as the active person: counts and the attention list across all profiles, each row naming the person; following a row switches to that person.
- A person can be removed: only after typing their first name, and it removes their profile, details, requests, events and records in one transaction. The last remaining profile cannot be removed (that is what "Delete everything" is for).
- Names of people are personal data: first names appear only in server-rendered pages for an unlocked session, never in a plaintext column, a log, a URL or browser storage.
- A vault made before this change (one profile) opens unchanged.

### B2. Check again later
- When a request is recorded as done (`completed`), it gets a check-again date: 180 days later, from a new rule-pack field `recheck_days` whose comment says it is the app's own choice, not a legal period. Derived from the completion event's date, not stored separately unless needed for a query.
- When that date has passed, the dashboard's attention list shows "Check {broker} again", lowest in the order. The row offers "Prepare a new request" (a new request for the same broker, kind and channel, linked to the old one through `parent_request_id`, shown on both timelines as plain text) and "Not needed" (recorded as an event; the reminder does not return).
- A person who prepared a new request from a reminder does not get the reminder again for the old request.

## Runtime checklist

Exercise each through the real UI in Playwright with screenshots or logs in `.evidence/m3c/`. First persona as in M2 and M3 (Zebediah Quartermaine and the rest). Second persona: Marigold Quartermaine, `marigold.q@example.test`, mobile 0491 570 157, 7 Wattle Lane, Newtown NSW 2042.

| ID | Check | Part |
|---|---|---|
| A-R1 | Two tabs on one draft: after "Write the letter again" (or a save) in the first, saving and "I've sent it" in the second are both refused with a message, and nothing is written | A |
| A-R2 | Remove the address line from a letter by hand and send it: the record lists no address, and the complaint prepared later carries none | A |
| A-R3 | A complaint that answers a reply cannot be sent after a later reply is recorded, and the page does not offer it | A |
| A-R4 | With the scripts held back, the letter box, the reply form and the outcome box take no typing; once loaded they work; with scripts off the page says the app needs JavaScript | A |
| A-R5 | Unlock with the recovery key, set a new passphrase with the recovery key and no current passphrase; the old passphrase fails, the new one unlocks, the recovery key still unlocks | A |
| A-R6 | Restore still works for a good backup; a 50 MB cross-site post to `/setup/restore` and to another route is refused without the server's memory growing by more than a few megabytes; an upload cut off part-way leaves no file and no uncaught error in the log | A |
| A-R7 | A fixture entry whose form takes only stop-marketing (`kinds`) offers post or email for access and never the form; `registry:check` refuses a `kinds` value outside `honours`; the guided page shows the `form_note` | A |
| B-R1 | Add Marigold as a second person; her broker list, requests and dashboard are her own; switching back shows Zebediah's | B |
| B-R2 | While Marigold is active, the address of one of Zebediah's requests answers 404, and a server action sent with his request's ID changes nothing | B |
| B-R3 | "Everyone" on the dashboard counts both people's requests and names the person on each row; following a row switches person | B |
| B-R4 | Removing Marigold needs her first name typed, removes her rows and none of Zebediah's; the last person cannot be removed | B |
| B-R5 | Database scan after both people have requests, replies and a complaint: neither person's names, emails, phone digits or streets appear in the file, the log, URLs, cookies or browser storage | B |
| B-R6 | A request recorded as done 181 days ago shows "Check {broker} again"; "Prepare a new request" makes a linked request and the reminder goes; "Not needed" on another removes it for good; one done 179 days ago shows nothing | B |
| ALL | `npm run typecheck`, `lint`, `registry:check`, `test`, `build`, `e2e` pass under Node 24; every earlier browser check still passes (updated where this brief changes behaviour) | A, B |

## Done when

Every checklist item passes with evidence, and `.planning/STATE.md` and the README's "What exists today" table describe the new state accurately.

## Out of scope

Other countries' letters and regulators; sharing a vault between devices; separate passphrases per person (one passphrase means the household trusts each other: say so in the README); SMTP or IMAP; AI; any new or changed broker contact detail or form data; sending or lodging anything.

## Report back

About 300 words, then one table: checklist ID | result | evidence path | file:line of the code or test that covers it. List separately every deviation from this brief with its reason, anything you did not verify, and any security or privacy concern you noticed.
