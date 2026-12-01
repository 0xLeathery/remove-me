# M3 brief: tracking, replies, complaints and escalation

Branch `m3-tracking-escalation`, stacked on `m2-profile-registry`. Two implementers, one after the other: Part A (the life of a request after it is sent), then Part B (passphrase, backup restore, a batch of Minor findings). Read `CLAUDE.md` first; its rules are binding.

## Goal

After M2 a person can send a request. After M3 the app tells them a month later who has not answered, hands them the complaint to send to the company, and a month after that hands them what the regulator's complaint form asks for. They can also change their passphrase and get their vault back from a backup file.

## What the regulator says (read on 2026-12-01; this is the basis for the design)

Source pages: `https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency` and `https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us` (updated 2 March 2026).

- A person must complain to the organisation first, in writing is best, and give it at least 30 days.
- The first page carries a privacy complaint template ("I am writing to you to make a privacy complaint, about how … has handled my personal information. On [date] … To resolve this complaint, I would like your organisation to … If I do not receive a response … within a reasonable time (generally 30 days) or the complaint is not resolved, I may contact the Office of the Australian Information Commissioner (OAIC) to make a privacy complaint."). The complaint wording in A3 is written from that template; it is not a copy of it. (Added after the review, which found the brief did not record this.)
- If it does not respond within 30 days, or the person is not happy with the response, they can lodge a complaint with the OAIC. That complaint must be in writing, through the OAIC's online form (`https://webform.oaic.gov.au/prod?entitytype=Complaint&layoutcode=ComplaintWF`), or by its downloadable form sent by email or post.
- The OAIC complaint must include: the person's name; contact details; the organisation's name; a description of the complaint (what happened and when); a copy of the written complaint made to the organisation and its response; any reference numbers; any action the organisation has taken; the outcome wanted; the organisation's ABN if known.
- For some industries (energy and water, financial services, telecommunications, public transport in Victoria, tolling) an external dispute resolution scheme may have to be tried before the OAIC.

So the path for one request is: **request sent → 30 days → complaint to the organisation → 30 days → OAIC complaint.** The app prepares text at each step; the person sends or lodges it. The app sends nothing.

## Part A: the life of a request (first implementer)

### A1. Replies and the timeline
- Stored states stay as they are in the database: `draft`, `sent`, `acknowledged`, `action_required`, `completed`, `refused`, `closed`, `escalated`.
- On a request that has been sent, the person can record what happened, each with a date (same rules as the sent date: the browser's date, not after today plus one day, not before the request was sent) and an optional note of up to 2,000 characters, stored sealed:
  - "They acknowledged it" → `acknowledged`
  - "They asked me for something" → `action_required` (and "I've dealt with that" → back to `acknowledged`)
  - "They say it is done" → `completed`
  - "They refused" → `refused`
  - "Close this request" (no longer needed) → `closed`
- Allowed moves, enforced on the server: `sent → acknowledged | action_required | completed | refused | closed`; `acknowledged ⇄ action_required`; `acknowledged | action_required → completed | refused | closed`; `refused → closed`; `escalated → completed | closed`; and the complaint and escalation moves in A3 and A4. Nothing leaves `completed` or `closed`. A draft takes no reply.
- "Correct the sent date" on a sent request with no later events: changes `sent_at` and the due date and adds an event saying so.
- The request page shows a timeline: every event in order with its date, a plain-words label and its note. Events are append-only, as now.

### A2. What was disclosed, as sent
- When a request is marked sent or submitted, seal a snapshot of the details it disclosed (labels and values) with the request. A sent request shows that snapshot, not the profile as it is today. Requests sent before this change keep the old behaviour, labelled as "your details as they are now".
- A draft whose recipient (email address, postal address or form link) no longer matches the registry entry shows a notice with both values and a button "Use the current details"; a draft for a broker that is no longer verified cannot be sent and says why. Unit tests are enough for this item.

### A3. Overdue, and the complaint to the organisation
- A request is overdue when it is `sent`, `acknowledged` or `action_required` and today (the browser's date) is after its due date. Derived, never stored.
- For an overdue request, or one that is `refused`, the request page offers "Prepare a complaint to {broker}". It is not offered otherwise, and the server refuses it otherwise.
- The complaint is a letter kept with the same request (sealed: recipient, subject, body, the body as the template wrote it). It goes to the same recipient by the same channel as the request. For a web-form request, it goes to the entry's email channel if there is one, else its postal address; if the entry has neither, the page says there is no address for a written complaint and points to the company's privacy policy (`source_url`), and no letter is made.
- It discloses exactly what the request disclosed (the A2 snapshot), nothing more.
- Template `au-complaint`, version 1, a pure function with snapshot tests, same header, details block, reference line and sign-off as the letters. Subject: `Privacy complaint about my request of {sent date} (ref {ref})`. Middle section, exactly:

```
I am writing to make a privacy complaint about how {organisation} has handled my personal information.

On {sent date} I sent you a request under Australian Privacy Principle {principle} in Schedule 1 to the Privacy Act 1988 (Cth), reference {ref}, asking you to {what was asked}.

{one of the two paragraphs below}

To resolve this complaint, I would like you to act on my request and confirm in writing to {contact email} that you have done so.

If I do not receive a response within {complaint_response_days} days of the date of this letter, or the complaint is not resolved, I may make a privacy complaint to the Office of the Australian Information Commissioner.
```
  - `{principle}` and `{what was asked}`: `7.6`, "stop using or disclosing my personal information for direct marketing and tell me the source of that information"; `12.1`, "give me access to the personal information you hold about me"; `13.1`, "correct personal information you hold about me".
  - No response: `I have not received a response. More than {days since sent} days have passed since then, and I consider that a reasonable period to respond has ended.`
  - Refused or unsatisfactory (the person must type why, up to 2,000 characters): `You responded on {date of the refusal event}, but your response does not resolve my request: {their text}`
- The complaint page has the same tools as a letter: edit, the changed-wording notice, Copy, "Open in mail app", `.eml`, and "I've sent the complaint" with a date. Sending it adds an event, and sets a new due date of that date plus `complaint_response_days` (30, added to the rule pack with the source page). The stored state does not change (a refused request stays `refused`).
- A request whose complaint is sent shows "Complaint sent {date}, reply due {date}" on its page and in lists.

### A4. The regulator
- When the complaint was sent and its due date has passed, or the organisation answered the complaint unsatisfactorily (the person records "They refused" after the complaint), the request page offers "Prepare your OAIC complaint". Not before, and the server refuses it before.
- This is not a letter. It is a page of text for the person to paste into the OAIC's own form, with a heading for each thing the OAIC says a complaint must include, in the OAIC's order: your name; your contact details (the contact email, and nothing else unless the request disclosed it); the organisation (its legal name when the entry has one, and its site); what happened and when (built from the timeline: what was asked and under which principle, when and how it was sent, each recorded reply with its date and note, the complaint and its date, and that no response came or what the response was); your complaint to the organisation (its full text and date) and its response; reference numbers (the reference code); action the organisation has taken (from the recorded replies, or "None that I know of"); the outcome you want (editable, default by kind: act on the request and confirm in writing). ABN: a line saying to add it if known.
- Each section has a Copy button; "Copy everything" and "Download as a text file" (built in the browser) cover the whole. A link to the OAIC's online form opens in a new tab with `noreferrer noopener`. The page states the 30-day rule, that the app lodges nothing, that the complaint can be withdrawn at any time, and that some industries have a dispute scheme that may need to be tried first (one sentence, with a link to the OAIC page above).
- "I've lodged it with the OAIC" with a date → `escalated`, with an event.
- The rule pack gains the regulator's form address, the two source pages and the date they were read. Nothing regulator-specific is hard-coded outside the rule pack and the template.

### A5. Dashboard
- Counts by state (drafts, waiting for a reply, needs you, finished), and a "Needs your attention" list, most urgent first: requests where they asked for something; overdue requests ("Prepare a complaint"); complaints past their due date ("Prepare your OAIC complaint"); drafts not yet sent. Each row links to the request. An empty list says so plainly.

### A6. Other things you can do
- A page listing one-off actions for the profile's country, from the rule pack (`one_off_actions`: title, summary, link, source page, date read). Australia has one: the Do Not Call Register, `https://www.donotcall.gov.au/consumers/register-your-numbers`, source `https://www.donotcall.gov.au/about/about-the-do-not-call-register`, read 2026-12-01. Use only these facts: it is run by the ACMA; registering an Australian number used for private or domestic purposes is free and done once; a number stays registered until removed; it opts the number out of most unsolicited telemarketing calls; telemarketers have 30 days to recognise a registration.
- The person can mark an action done with a date; that is stored sealed and survives a restart.

## Part B: passphrase, restore, Minor batch (second implementer)

### B1. Change passphrase and recovery key
- Settings: "Change passphrase" asks for the current passphrase and a new one twice (same rules as setup). It re-wraps the data key; nothing is re-encrypted. The old passphrase stops working, the recovery key keeps working, the session stays unlocked.
- Settings: "Make a new recovery key" asks for the passphrase, shows the new key once with the same "I've saved it" step as setup, and the old key stops working. The "recovery key not saved" warning from setup must also be reachable after a lock or restart (shown in the app until the key is confirmed or replaced).

### B2. Restore from a backup
- `/setup`, when no vault exists, also offers "Restore from a backup file". The upload is checked before anything is written: size cap (50 MB), SQLite header, the tables and `vault_meta` row a vault has, a schema version this build knows. A file that fails says why and writes nothing. A good file becomes the vault (mode 0600) and the person is sent to `/unlock`.
- Never restores over an existing vault: with a vault present the route refuses, and Settings says to use "Delete everything" first.
- "Download backup" writes its temporary copy somewhere that is removed even if the request dies, and does not hold the whole file in memory more than once.
- The restore upload is the only place a file comes into the app: no path from the file name is used, and the upload never touches anything outside the data directory.

### B3. Minor batch (from `reviews/M2-findings.md`)
1. A body made only of invisible characters (zero-width space, BOM, no-break space) cannot be saved or sent.
2. `disclosed.ts`: the form's Email field always gets the contact email.
3. The prepare screen shows the entry's `limits`.
4. The link without a body is length-checked too; over the limit it carries the recipient only.
5. The prepare form's default channel is email, then the web form, then post.
6. The guided form shows phone numbers in international form.
7. `/healthz` reuses its last result for 30 seconds instead of writing on every request.
8. Lint ignores `.evidence/`; the unverified-entry field list is tied to the schema by a test; the test that repeats its own constant is replaced or removed; the leftovers in the findings file's "Code and copy" row are removed.
9. The e2e fixture broker is not left in the build output after a killed run (or is loaded another way).

## Runtime checklist

Exercise each through the real UI in Playwright with screenshots or logs in `.evidence/m3/`. Persona as in M2 (Zebediah Quartermaine and the rest). To make a request overdue, mark it sent with a date in the past (the form allows up to a year back); do not fake the clock.

| ID | Check | Part |
|---|---|---|
| A-R1 | On a sent request, record an acknowledgement with a date and a note: the state changes, the timeline shows created, sent and acknowledged in order, and the note's text is not in the database file | A |
| A-R2 | "They asked me for something" and back; done; refused; closed. A reply on a draft, on a closed request, or dated before the request was sent is refused by the server | A |
| A-R3 | A request sent 31 days ago is overdue on the dashboard under "Needs your attention"; one sent 29 days ago is not | A |
| A-R4 | The complaint for the overdue request has the exact wording, the reference, the sent date and the right principle, goes to the same recipient, and "I've sent the complaint" sets a due date 30 days on and adds a timeline event. It is not offered for a request that is not overdue or refused | A |
| A-R5 | A refused request's complaint requires the person's reason and carries it | A |
| A-R6 | With the complaint sent 31 days ago, the OAIC page appears with every required section filled from the timeline, Copy and the text file work, the form link has the right `href`, and "I've lodged it" makes the request `escalated`. Before the complaint is overdue the page is not offered and its address answers 404 or refuses | A |
| A-R7 | After a request is sent, changing the profile's address does not change what the sent request says it disclosed | A |
| A-R8 | The dashboard counts match the requests, and the attention list is in the stated order | A |
| A-R9 | The Do Not Call Register action shows with its link; marking it done with a date survives a restart | A |
| B-R1 | Change passphrase: a wrong current one is refused; afterwards the old one fails, the new one unlocks, the recovery key still unlocks, and the data is intact | B |
| B-R2 | New recovery key: shown once, the old key fails, the new one unlocks | B |
| B-R3 | Download backup → Delete everything → Restore on `/setup` → unlock: profile, requests, events and the complaint are all there. A text file, a SQLite file that is not a vault, and an oversized file are each refused with a reason and nothing is written. Restore is refused while a vault exists | B |
| B-R4 | An invisible-only body is refused; the prepare page shows the limits; the guided form shows `+61 491 570 156`; two `/healthz` requests in a row make one write | B |
| ALL | `npm run typecheck`, `lint`, `registry:check`, `test`, `build`, `e2e` pass under Node 24; every M1 and M2 browser check still passes (updated where this brief changes behaviour) | A, B |

## Done when

Every checklist item passes with evidence; with a request sent more than 30 days ago the dashboard shows it as overdue with a complaint ready to send; backup → delete everything → restore round-trips; and `.planning/STATE.md` and the README's "What exists today" table describe the new state accurately.

## Out of scope

Additional household profiles; reminders to re-check a broker later; recording web forms' fields; other countries' letters and regulators; SMTP or IMAP; AI; any new or changed broker contact detail; sending or lodging anything.

## Report back

About 300 words, then one table: checklist ID | result | evidence path | file:line of the code or test that covers it. List separately every deviation from this brief with its reason, anything you did not verify, and any security or privacy concern you noticed.
