# remove-me

remove-me is a self-hosted web app for a household in Australia. It runs on your own machine and keeps each person's details in one encrypted file there. For each data broker it knows, it writes the privacy request that fits that company, and hands it to you to send from your own mailbox or to enter into the company's own form. Then it keeps the record: what you sent and which of your details it disclosed, what the company answered, when a reply is overdue, the complaint to send next, and after that the text for the regulator's complaint form.

## What it does not do

- **It sends nothing.** The app never contacts a broker or the regulator. Every request, complaint and form leaves from your own mail app, your own letterbox or your own browser. You then tell the app the date.
- **It does not get your data deleted.** Australian law gives no general right to have a company delete what it holds about you. The requests the app writes are the ones the Australian Privacy Principles (APPs) do give:
  - stop using and disclosing my details for direct marketing, and tell me where you got them (APP 7);
  - give me access to what you hold about me (APP 12);
  - correct what is wrong (APP 13).
- **It is not legal advice.** See [Not legal advice](#not-legal-advice).
- **It covers Australia only today.** Only Australia can be chosen as the country a person lives in, and only Australian entries in the broker list can be used.
- **It stores no identity documents.** If a company asks for proof of identity, you attach it in your own mail app.
- **It needs no account.** There is no sign-up, no hosted database, no mail service and no AI key.

## Status

**Pre-alpha.** Version 0.1.0; no release has been published. Do not rely on it yet.

- It was built in milestones. Each one had a written brief with a runtime checklist, was built test-first, and was then checked by a verifier (who ran it) and a reviewer (who read it), with one round of fixes. The findings are in [.planning/reviews/](.planning/reviews/), and the detailed state of every part is in [.planning/STATE.md](.planning/STATE.md).
- **No real person has used it end to end.** No request written by this app has been sent to a broker. Development never contacts a real company, and the tests use made-up people and made-up brokers.

What has been checked:

- The whole path, from a new vault to the regulator's page, in automated browser tests in Chromium (on macOS, and on Ubuntu in CI). At the end of the last milestone there were 1,531 unit tests and 145 browser tests.
- The wording of the three request letters, against the regulator's published text of APP 7, 12 and 13, on 1 December 2026. The regulator is the Office of the Australian Information Commissioner (OAIC).
- The contact details of the thirteen brokers, each read from the company's own site on 1 December 2026.
- That no detail of the made-up test people can be found in the database file, the server's log, any address or the browser's storage (scanned by the verifier).
- The Docker image, in CI only: it builds, runs as a non-root user, answers the health check and refuses a request for another host name.
- Node.js 24.15.0, the stated minimum, in CI only: a job builds the app on exactly that version, runs the unit tests and starts the server.

What has not been checked:

- **Any browser other than Chromium.**
- **A real mail app.** Nobody has followed the "Open in mail app" link into a mail app, or opened the downloaded `.eml` file in one.
- **The wording, by a lawyer.** The letters were checked against published text, which is not the same thing. The complaint letter is based on the complaint template the OAIC publishes and is not a copy of it.
- The OAIC's complaint form. No test opens it, and nobody has compared the app's headings with the live form.
- The brokers' web forms beyond reading them once. No test opens a company's form.
- The whole path inside a Docker container. Treat Docker as untested for real use.
- Windows.
- The browser tests on Node.js 24.15.0. They ran on 24.23 (on this project's own machine) and on the newest Node.js 24 (in CI).

## Quick start

You need a computer you trust, a current browser and either Node.js or Docker. The app needs JavaScript in the browser.

### With Node.js

Node.js 24.15 or later is required, because the app uses Node's built-in SQLite. On an older version the server refuses to start and says which version it needs.

```bash
git clone https://github.com/0xLeathery/remove-me.git
cd remove-me
npm install
npm run build
npm start
```

Then open http://127.0.0.1:3000.

- No environment variables and no `.env` file are needed.
- http://localhost:3000 works too. Use the same one each time: the browser keeps the session for each name separately.
- The server listens on this machine only (127.0.0.1).
- Start the built app with `npm start`. It keeps the data folder in the project folder, not inside the build folder, which the next build would delete. You can also run `node .next/standalone/server.js` yourself, but then you must set `REMOVE_ME_DATA_DIR` to a folder outside the build folder or it refuses to start, and it listens wherever your shell's `HOSTNAME` points (127.0.0.1 if it is unset). Some Linux systems set `HOSTNAME` to the machine's name, which can put the app on your network: use `npm start`.
- To use another port: `npm start -- --port 3001`.
- **Your data** is one file, `data/remove-me.db`, in the project folder (where `package.json` is). Set `REMOVE_ME_DATA_DIR` to keep it somewhere else.
- **To stop:** press Ctrl+C. The key is held in memory only, so the vault is locked the next time you start.
- **To update:** download a backup first (Settings), then:

```bash
git pull
npm install
npm run build
npm start
```

A vault made by an earlier version is brought up to date when it is opened.

### With Docker

```bash
git clone https://github.com/0xLeathery/remove-me.git
cd remove-me
docker compose up --build
```

Then open http://127.0.0.1:3000.

- The container's port is published on this machine's 127.0.0.1 only, so the app is not offered to your network.
- **Your data** is in the Docker volume `remove-me-data`, mounted in the container at `/data`.
- To run it in the background, add `--detach`.
- **To stop:** press Ctrl+C, or run `docker compose down`. The volume is kept.
- `docker compose down --volumes` deletes the volume, **and the vault with it**.
- **To update:** download a backup first, then `git pull` and `docker compose up --build`. The volume is kept.
- The compose file restarts the container with Docker until you stop it (`restart: unless-stopped`).

### Settings

| Variable | What it does | Default |
|---|---|---|
| `REMOVE_ME_DATA_DIR` | The folder that holds the database file | `./data` (`/data` in Docker) |
| `REMOVE_ME_IDLE_LOCK_SECONDS` | Idle time before the vault locks itself | `900` (15 minutes) |
| `REMOVE_ME_ALLOWED_HOSTS` | Extra host names the server answers to, comma-separated, each with or without a port. Read [SECURITY.md](SECURITY.md) before you set it | none (loopback names only) |
| `PORT` | The port the server listens on (`npm start -- --port` does the same) | `3000` |
| `HOSTNAME` | Where the server listens when it is run without `npm start` (the Docker image sets it to `0.0.0.0` inside the container). `npm start` ignores it and listens on 127.0.0.1 unless you pass `--hostname`; read [SECURITY.md](SECURITY.md) first | unset |

### If it does not start

- "No production build found. Run `npm run build` first." means what it says. "The production build is incomplete" means a build stopped part-way; run `npm run build` again. `npm start` starts only the project's own server, never a half-finished build.
- "EADDRINUSE" means something else is using the port: stop it, or use `npm start -- --port 3001`.
- `npm install` reports known vulnerabilities in some development tools. They are not part of the app you run (`npm audit --omit=dev` reports none).
- On a Node.js older than 24.15 the server refuses to start and names the version it needs.
- The server refuses to start when the data folder would be inside the build folder. Use `npm start`, or set `REMOVE_ME_DATA_DIR` to a folder outside it.
- The server refuses to start on a Node.js whose built-in SQLite lacks the defensive settings the app needs.
- `GET /healthz` answers 200 with `{"status":"ok"}` when the data folder can be written, SQLite works there and the broker files load, and 503 otherwise. It needs no passphrase and says nothing about the vault.

Use over a network is not supported in this version. The app is served over plain http and is meant to be opened on the machine it runs on.

## How it works

This is the path a person takes.

1. **Set a passphrase and save the recovery key.** The first screen asks for a passphrase of at least 12 characters. It then shows a recovery key once. Write it down: nobody can reset a forgotten passphrase for you; the recovery key is the only way to set a new one, and without the passphrase or the recovery key the data cannot be read by anyone, you included.
2. **Add yourself.** A short wizard asks for your name, any former names, your state or territory, your addresses, phone numbers and email addresses, and which mailbox brokers should reply to. Nothing is stored until you press "Save profile".
3. **Add the others in your household.** Settings has "Add a person", for up to eight people in one vault. Each person has their own details, requests and records. The header says whose are on the screen and switches between them.
4. **Pick a broker.** The Brokers page lists the checked companies for where you live. Each entry shows how the company takes requests, what you can ask it for, any limits, the date its details were read and a link to the page they were read from.
5. **Prepare a request and choose what to disclose.** You choose the kind of request, the channel where there is a choice, and which of your details the company is given. Your first and last name and your contact email are always given. Every address, phone number, other email and former name is given only if you tick it. A correction needs your own words for what is wrong.
6. **Send it yourself.** How depends on the channel:
   - *A letter by email:* "Copy letter", "Open in mail app" or "Download .eml" (an unsent message that a mail app should open as a draft). The letters are too long for a mail link to carry, so "Open in mail app" copies the letter to the clipboard and opens your mail app with the address and subject filled in, for you to paste the letter.
   - *A letter by post:* copy the letter, print it and post it.
   - *The broker's own web form:* a guided page shows the form's link, what to ask for, and each field the form has with the detail you chose for it and a Copy button. You fill in and submit the form on the company's site.

   Then you press "I've sent it" or "I've submitted it" and give the date.
7. **Record replies.** On a sent request you record what happened, each with a date and an optional note: they acknowledged it, they asked you for something, they say it is done, they refused, or you close it. The dashboard lists what needs your attention, most urgent first.
8. **After 30 days, a complaint to the company.** A request that is still open 30 days after you sent it is overdue. For an overdue or refused request the app writes a complaint letter to the company, which you send the same way. The OAIC expects you to complain to the company first and to give it 30 days.
9. **After 30 more, the regulator's form.** When the complaint's 30 days have passed, or the company refused it, the app lays out what the OAIC's complaint form asks for, filled in from your record, each part with a Copy button. You paste it into the OAIC's own form and lodge it yourself, then record the date.
10. **A reminder 180 days after a request is done.** Brokers keep collecting, so your details can come back. 180 days after a company said a request was done, the dashboard suggests checking that company again. The 180 days are this app's own choice, not a period set by any law.

There is also a page of one-off actions for your country. Australia has one: the Do Not Call Register. The app only links to it and lets you note the day you did it.

## The brokers it knows

Thirteen Australian entries are verified. Each was read from the company's own site on 1 December 2026, and each entry in [registry/brokers/](registry/brokers/) names the page it was read from. "Stop marketing" means the APP 7 request: stop using my details for direct marketing and name your source.

| Broker | How it takes requests | What you can ask for |
|---|---|---|
| Acxiom Australia | Web form; post (to the United States) | Stop marketing, access |
| Apollo.io | Email; one web form to stop marketing, another for access | Stop marketing, access, correction (correction by email only) |
| ContactOut | Email | Stop marketing |
| Cotality Australia (formerly CoreLogic) | Email | Stop marketing |
| Domain and Allhomes (CoStar Group) | Email; web form | Access, correction |
| Equifax Australia Marketing Services | Email; post | Stop marketing, access |
| Experian Australia | Web form | Stop marketing |
| LiveRamp Australia | Web form | Stop marketing, access, correction |
| Lusha | Email; a web form for each kind of request | Stop marketing, access, correction |
| Quantium | Email | Stop marketing, access |
| RocketReach | Email; web form; post (to the United States) | Stop marketing |
| White Pages Australia (Thryv) | Email | Access, correction |
| ZoomInfo | A web form for each kind of request; email; post (to the United States) | Stop marketing, access, correction |

Things to know about these entries:

- Equifax's and Experian's entries cover marketing data only. Credit reporting information is outside them.
- Lusha, Quantium and ZoomInfo are written to at an address the company gives as a general privacy contact, not as its stated address for requests. Lusha and ZoomInfo may answer a letter by pointing you to their form.
- Five of these companies (Apollo.io, ContactOut, Lusha, RocketReach and ZoomInfo) describe no process specific to Australia in their privacy policies. Whether the Privacy Act 1988 applies to them depends on whether they carry on business in Australia, so they may answer under their own policy. Each entry says so.
- The fields of the web forms are recorded for six of the eight companies that have one. Lusha's and ZoomInfo's were not read; for those the guided page lists your chosen details to copy. Experian's field list came from an automated fetch of its page, not from a person reading the form.

The registry also holds 59 unverified names from the project's original US list: each is a name, a site, a category and a country, holds no contact details, sits behind "Show unverified entries (59)" and cannot be used to prepare anything.

## Your data

Everything is in one SQLite file, `remove-me.db`, in the data folder. The file is created readable by your user only.

**Encrypted in the file:**

- every person's names and former names;
- every address, phone number and email address;
- every letter and complaint, with the list of details it disclosed;
- your correction text, your notes on replies, your reasons in a complaint and the outcome you want from the regulator;
- which one-off action you marked as done, and the day you gave.

**Not encrypted in the file** (anyone who can read the file can read these without the passphrase):

- how many people the vault holds, and the country and state each says they live in;
- which rows belong to the same person, by a random ID;
- how many addresses, phone numbers, email addresses and former names each person has, and which email is the contact mailbox (not the address itself);
- which brokers each person prepared a request for; the kind of each request, its channel, its state and its reference code;
- the dates: when a request was sent and is due, when a complaint was sent and is due, and when rows were made and changed;
- the kind and date of each thing recorded on a request (sent, acknowledged, refused, complaint sent, lodged with the regulator, a reminder answered), though not your note;
- that one request was prepared from an earlier one;
- that a person has a record of one-off actions, and when it was last changed;
- whether a recovery key is still waiting to be confirmed as saved.

**Locking.** The vault locks when you press Lock, after 15 minutes with no activity, and whenever the server stops. Typing in a letter, the wizard or a profile card counts as activity.

**Passphrase and recovery key.** Settings has "Change passphrase" and "Make a new recovery key". Changing the passphrase asks for the current one; the old one stops working and the recovery key keeps working. If you forgot the passphrase, unlock with the recovery key ("Use your recovery key instead") and set a new passphrase with it. A new recovery key is shown once, and the old key stops working. Until you confirm that you saved a recovery key, every screen says it was not saved.

**Backups.** Settings has "Download backup". It gives you a copy of the same encrypted file, named `remove-me-backup-` and the date, with every person's data in it. A backup opens with the passphrase, or the recovery key, that the vault had when the backup was made. Changing either later does not change backups you already have.

**Restore.** An install with no vault offers "Restore from a backup file" on its first screen. The file is checked before it becomes the vault (at most 50 MB, whole, and exactly the shape this app makes), and a file that fails is refused with the reason. A backup is never restored over an existing vault: use "Delete everything" first.

**Removing a person.** "Remove this person", at the foot of that person's Profile page, removes them with all their details, requests and records after you type their first name and the vault's passphrase (or the recovery key, if you unlocked with it). Nobody else's rows are touched, and the last person in a vault cannot be removed. What it leaves behind:

- The removed rows are overwritten in the database file. While the removal ran, SQLite kept the old rows in a journal file beside the database and then deleted that file without overwriting it, so the disk's free space may still hold them for a while.
- A backup you downloaded earlier still holds that person's data.
- It tells no broker anything.

**Delete everything.** Settings has "Delete everything". After you type the words "delete everything", it forgets the key, deletes the database file and takes you back to the first screen. Backups you downloaded are not touched.

## Security in brief

The full threat model is in [SECURITY.md](SECURITY.md). The short version:

- **The file is encrypted with a key that only your passphrase or your recovery key can open.** The key is in the server's memory only while the vault is unlocked, and is dropped after 15 idle minutes or when the server stops.
- **One passphrase opens everyone's details.** A household shares one trust boundary: anyone who can unlock the vault can read, change, add and remove every person in it.
- **It listens on this machine only**, and refuses requests addressed to any other host name.
- **A web page open in the same browser cannot read the app's pages, post its forms or put it in a frame.** The app refuses requests that change anything unless they come from its own pages, and the session cookie is not sent with requests from other sites.
- **Requests are checked before the app reads them.** A request for another host name and a post from another site are refused unread. An upload over 1 MB (50 MB for a backup being restored) is refused unread when it states its size, and after at most 1 MB when it does not. This holds for `npm start` and Docker; `npm run dev` has only the checks inside the app.
- **It does not protect you from your own machine.** Someone at your unlocked browser, another program running as you, or a browser extension can read what you can read.
- **Not everything in the file is encrypted.** See the list above.
- **The hand-offs leave the vault.** A letter you copy is on the clipboard until you copy something else, and a downloaded `.eml` or text file is an ordinary file.

## Limits and known gaps

- **Australia only**, and thirteen brokers.
- **The app cannot promise that a company's form has an option for every kind of request.** Three entries (Apollo.io, Lusha, ZoomInfo) record which form takes which kind. For the others, each channel is offered for every kind the entry lists.
- **The record of what a letter disclosed follows the letter, with limits.** A detail you take out of the letter by hand is dropped from the record. A detail you type in yourself is in the kept letter but not on the list, and a detail you change by even one character is dropped, not replaced. Your name and contact email always stay on the record, whatever you do to the text. An address counts as given when its first line, as you entered it on your profile, and its postcode are both in the letter; written another way ("3/7 Wattle Lane" for "Unit 3, 7 Wattle Lane") it counts as taken out. An address or former name you took out stays on the record if it is also part of a longer one that is still in the letter.
- **For a web form, the record is what the guided page showed.** If your details changed after the page was opened, "I've submitted it" records nothing and asks you to reload the page.
- **What is recorded cannot be undone.** A recorded reply cannot be changed or taken back, only followed by another. A sent request cannot be discarded, and a completed or closed one cannot be reopened.
- **One complaint per request.** Once it is sent there is no second one, and its sent date cannot be corrected.
- **A complaint is dated the day it is prepared.** If you send it days later, edit the date in the letter or prepare it again.
- **A middle name is in no letter.** It is given to a web form only where the form requires one.
- **"Overdue" uses your device's date.**
- **Two people with the same first name look the same** in the person list, Settings and "Everyone". Open the profile to tell them apart.
- **No limit on wrong passphrases** beyond the time each try takes.
- **A tab left open on one person's page reloads itself** when another tab switches person, and loses what was typed there and not saved.
- **The backup download has no stated length**, so your browser cannot show how far it has got. A download that is cut off is still reported as failed, and a cut file is refused on restore.
- **Back and Forward do not ask** before you lose unsaved typing. Links, reloads, closing the tab and the Lock button do.
- **Postal addresses for three companies are in the United States.**
- **Not tried:** browsers other than Chromium, Windows, a real mail app, a screen reader.

The roadmap is in [.planning/ROADMAP.md](.planning/ROADMAP.md). The first version of this project was designed as a cloud app and never ran; that design is kept at the git tag `pre-local-first`.

## Contributing

The most useful contribution is a broker entry read from the company's own site, or a report that a company changed its process. The rules and the file format are in [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE).

## Not legal advice

Nothing in this project is legal advice. The request letters were checked against the regulator's published text and the complaint is based on the regulator's published template, but no lawyer has reviewed any of the wording, and it may not fit your situation.
