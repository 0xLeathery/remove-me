# Security

remove-me is pre-alpha. This page says what the vault protects, how, and what it does not protect against. It describes the app as it is today, gaps included. To report a problem, see [Reporting a vulnerability](#reporting-a-vulnerability).

Terms used here: the **vault** is the one database file that holds a household's data. A **person** is one member of the household in that vault. A **request** is what a person prepares for a broker; a **complaint** follows it; the **record** is what the app keeps about both.

## What the vault protects

The vault protects the personal details in the file from anyone who has the file but not the passphrase or the recovery key: a lost or stolen laptop, a copied backup, a synced folder someone else can read.

It also keeps personal details out of everywhere else the app writes. Nothing personal goes into the server's log, a page address, a cookie or the browser's storage. The running app makes no network calls of its own.

That is the whole promise. It does not protect an unlocked vault from the person at the keyboard or from other software on the same machine. The sections below say so case by case.

## How it protects it

Each mechanism is named once here.

- **The passphrase and the data key.** The passphrase (12 to 1,024 characters, normalised to Unicode NFKC) goes through scrypt (N = 2^17, r = 8, p = 1, a 16-byte random salt; about 128 MB of memory for each try). The result is a key that wraps a random 32-byte data key with AES-256-GCM. The data key is what encrypts the data. No other check of the passphrase is stored: opening the wrap is the check.
- **The recovery key.** 160 random bits, shown once as 32 characters in groups of four. It goes through HKDF-SHA256 to a second key that wraps a second copy of the same data key. The recovery key itself is never stored. Until you confirm that you saved it, every screen says it was not saved.
- **Sealed rows.** Each row's personal content is one value encrypted with AES-256-GCM under the data key, with a fresh random 96-bit nonce. The encryption is bound to the row's table, its row ID and the key version, so a sealed value copied to another row or table does not open.
- **The key in memory.** While the vault is unlocked the data key lives in the server's memory only, as a key the Web Crypto API will not export. It is never written to disk.
- **The idle lock.** The key is dropped after 15 minutes without activity (`REMOVE_ME_IDLE_LOCK_SECONDS`), by the next request or by a timer when no request comes. Stopping the server drops it too. Pages left open hide their content when they learn the vault is locked.
- **The session cookie.** Unlocking sets a cookie, `rm_session`, holding 32 random bytes. It is `HttpOnly`, `SameSite=Strict`, has no expiry (it goes when the browser closes) and is not marked `Secure`, because the app is served over plain http on this machine. The server keeps only a SHA-256 hash of it, in memory. There is one session at a time: a new unlock ends the earlier one.
- **The Host check.** Every request must be addressed to `localhost`, `127.0.0.1` or `[::1]` (or a name listed in `REMOVE_ME_ALLOWED_HOSTS`). Anything else is answered 403. This is what stops DNS rebinding, where a site's own name is pointed at your machine.
- **The Origin check.** A request that is not a GET or HEAD is refused when the browser marks it `Sec-Fetch-Site: cross-site`, or when its `Origin` differs from the app's own in scheme, host or port.
- **The content security policy.** Every page and every refusal the app or its front makes carries a policy under which a page runs only scripts the server put there (a fresh nonce for each response, `'strict-dynamic'`), loads images, fonts and connections from the app only, posts forms to the app only (`form-action 'self'`) and cannot be framed (`frame-ancestors 'none'`). Styles still allow inline, because the toast library needs it. Answers also carry `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, so no address of the app reaches a broker's site when you follow a link. A few answers made below the app carry none of these headers: Node.js's own answer to a malformed request, and the framework's redirect for an address ending in `/.`. Neither has content.
- **The person mark.** Every page shown for a person carries 16 random bytes that stand for "the person this page showed". Every form sends them back, and the server saves nothing when the session has since moved to someone else. This stops one person's details being written into another's profile by a stale tab. It is not a defence against another site, and it is not a secret from whoever is at the browser.
- **Scope by person.** Every read and write of a request or its record carries the active person's ID in the database query itself. Another person's request answers "not found".
- **The front.** The built server (`npm start`, the Docker image) is the project's own: one Node.js server whose first step, before the framework sees anything, is the Host and Origin checks above and a size cap on the request body: a body that states its size is refused unread when it is over the cap, and one that does not is counted as it arrives and refused once it passes the cap (1 MB for every address, 50 MB for a backup being restored). A refused request is answered without its body being read. A trailing or doubled slash is redirected only for a request that passed. WebSocket upgrades are refused. The same checks run again inside the app. `npm run dev` has no front, only the checks inside the app.
- **Where it listens.** `npm start` and `npm run dev` listen on 127.0.0.1 only; `npm start -- --hostname` changes that. The built server run by hand (`node .next/standalone/server.js`) listens on whatever the `HOSTNAME` environment variable names, or 127.0.0.1 when it is unset. Some Linux shells set `HOSTNAME` to the machine's name, which would put the app on the network: use `npm start`. In Docker the server listens on every interface inside the container, and the compose file publishes the port on the host's 127.0.0.1 only. `npm start` refuses a build whose server is not the project's own.
- **The Node.js floor.** The server refuses to start on a Node.js older than 24.15.
- **The file.** The database file and the working files of a backup or restore are created readable by your user only (mode 0600). Deleted rows are overwritten in the file (`secure_delete`). Every connection to the file uses SQLite's defensive settings, and the server refuses to start where it cannot.

## What it does not protect against

Each case says who, what they can do, and why.

### Someone at your unlocked browser

- **Who:** anyone who can use your browser while the vault is unlocked, including the other members of the household.
- **What they can do:** read and change every person's details, requests and records; add a person; download a backup; delete everything. They cannot change the passphrase or remove a person without typing the current secret (the passphrase, or the recovery key in a session unlocked with it), and cannot make a new recovery key without the passphrase.
- **Why:** one passphrase opens everyone's details. A household shares one trust boundary, by design. Lock the vault when you walk away; the idle lock is a backstop, not a guard.

### Another program running as you

- **Who:** any program running under your user account, or an administrator of the machine.
- **What they can do:** read the database file (and everything in it that is not encrypted); read the server's memory, which holds the data key while the vault is unlocked; read the browser's cookies; read the clipboard; record what you type, the passphrase included. They can also tie the server up: a body that does not state its size is held, up to 1 MB, while it arrives, and nothing limits how many connections can do that at once, so a thousand slow uploads made the server hold about a gigabyte of memory (measured).
- **Why:** the app is an ordinary program with your user's rights. It has no way to defend itself against software with the same rights.

### A browser extension

- **Who:** any extension allowed to read the pages you visit.
- **What it can do:** read everything the app shows, read what you type into it, and act as you.
- **Why:** extensions run inside the page with the browser's permission. The content security policy does not apply to them.

### A web page open in the same browser

- **Who:** any site you have open in another tab, or content it embeds.
- **What the guard stops:** reading the app's pages; posting its forms or calling its actions; framing it; reaching it under another name by DNS rebinding. The session cookie is not sent with requests from other sites.
- **What it can still do:**
  - Make your browser send requests to the app. Under `npm start` and Docker the front refuses them before their body is read: measured, six refused 50 MB uploads changed the server's memory by under 1 MB. Under `npm run dev` there is no front, and each such upload costs the server memory (about 20 MB each was measured before the front existed). No data is exposed either way.
  - Cause one small scratch write in the data folder, at most once in 30 seconds, by asking for `/healthz`.
- **Why:** a browser will send requests to 127.0.0.1 on behalf of any page. The app cannot stop them being sent, only refuse them.

### A page served from another port on this machine

- **Who:** a page from another local web server, for example a development server you run.
- **What it can do:** its GET requests carry the session cookie and count as activity, so it can hold the vault open past the idle limit. It cannot read the answers, and its requests that change anything are refused by the Origin check.
- **Why:** browsers treat every port of one host name as the same site, so `SameSite=Strict` does not separate them.

### Another service on the same host name

- **Who:** any other web server reached under the same name (`localhost` on another port, or another path behind the same reverse proxy).
- **What it can do:** receive the session cookie when your browser visits it, and replay it to the app from a program of its own. A request with no `Origin` header passes the Origin check, which is aimed at browsers.
- **Why:** cookies are scoped to a host name, not to a port. Do not run software you do not trust on the same host name while the vault is unlocked.

### A network, or a reverse proxy set up wrongly

Use over a network is not supported in this version. `REMOVE_ME_ALLOWED_HOSTS` and `npm start -- --hostname` exist, and using them is at your own risk.

- **Who:** anyone on a network the app is offered to, or anyone who can reach it around a proxy.
- **What goes wrong:**
  - Over plain http on a network name, the passphrase and the session cookie cross the network in the clear. The cookie has no `Secure` flag.
  - On a plain-http network name, browsers do not send `Sec-Fetch-Site`. A form the browser posts before the page's scripts have loaded is then refused. Copy buttons need a secure context and tell you to copy by hand.
  - A proxy that adds TLS must send `X-Forwarded-Proto: https`, or every save is refused.
  - The app believes `X-Forwarded-Proto` from whoever sends it. The proxy must set the header itself and must be the only way in.
  - The Docker image listens on every interface inside the container. If you change the compose file's `ports` line, you offer the app to the network.
- **Why:** the app was built to be opened on the machine it runs on. An allowed-hosts entry that can never match (a URL, a path, a wildcard) is reported when the server starts.

### The hand-offs: mail link, clipboard and downloads

- **Who:** your mail app, your operating system, any program that reads the clipboard, anyone who can read your downloads folder.
- **What they get:**
  - "Open in mail app" is a `mailto:` link handed to the operating system. It always carries the broker's address, and the letter too when the whole link is at most 1,800 characters. If a webmail site is your mail handler, it would receive the link as part of an address (by reasoning; not observed).
  - The three letters as written are longer than that, so the letter is copied to the clipboard instead. It stays there until you copy something else. So does anything copied with "Copy letter" or a Copy button on the guided form or the regulator's page.
  - "Download .eml" and the regulator's "Download as a text file" save an ordinary, unencrypted file.
- **Why:** the app sends nothing itself, so the letter has to leave the vault to reach your mail app. Once sent, it is in your mailbox and with the company.

### Backups

- **Who:** anyone who gets a backup file.
- **What it holds:** a copy of the whole encrypted file, with every person's data and everything listed under [What is readable without the passphrase](#what-is-readable-without-the-passphrase).
- **What they can do:** try passphrases against it for as long as they like, at the cost of scrypt for each try. A backup opens with the passphrase and the recovery key the vault had when it was downloaded.
- **Why changing the passphrase does not help:** a passphrase change wraps the same data key again; it re-encrypts no row and keeps the vault's salt. An old backup with its old passphrase therefore still opens, and the data key taken from it could read a later copy of the vault's file. If a passphrase and a copy of the file have both leaked, the only fix today is a new vault.
- **Restoring:** a restored file is checked for its shape, not its content. The columns that are not encrypted are not authenticated. Restoring someone else's file and unlocking it with their passphrase gives you their vault. A restored file whose key settings ask for more memory or work than this version's own (about 128 MB for each try) is refused.

### Guessing the passphrase

- **Who:** anyone with the file, or anyone at the unlock screen.
- **What they can do:** guess. There is no limit on wrong tries at unlock, at "Change passphrase", at "Make a new recovery key" or at "Remove this person" beyond the cost of scrypt, and tries run one at a time.
- **Why:** the strength of the vault is the strength of the passphrase. The recovery key cannot be guessed.

### Removing a person, and "Delete everything"

- **What removal does:** one transaction removes the person's profile, details, requests and records, and overwrites those rows in the database file.
- **What it leaves:** while the removal ran, SQLite kept the old rows in a journal file beside the database, then deleted that file without overwriting it. The disk's free space may still hold them. Any backup downloaded earlier still holds the person's data, and opens with the passphrase it was made under.
- **What "Delete everything" does:** it forgets the key and deletes the database file and its journal files. The files are deleted, not overwritten; what the disk may still hold is the encrypted file. Backups are not touched.
- **Neither tells a broker anything.**

### Pages left open

A page learns that the vault was locked elsewhere at its next check, at most 15 seconds later, and a background tab brought forward can show its content until that check returns. After a switch of person in another tab, a tab that has not yet noticed still shows the earlier person; everything it sends is refused, and it reloads when it notices. Everyone's first names are in the header of every screen of a vault with more than one person.

## What is readable without the passphrase

Anyone who can read the file can read:

- how many people it holds, the country and state each says they live in, and which rows belong to the same person (by a random ID);
- how many addresses, phone numbers, email addresses and former names each person has, and which email is the contact mailbox (not the address);
- for each request: the broker, the kind, the channel, the state, the reference code, the letter template and its version, the sent and due dates, the complaint's sent and due dates, and whether it was prepared from an earlier request;
- for each thing recorded on a request: its kind and its date. So the file shows that a request was refused, complained about or lodged with the regulator, and when, though not why;
- that a person has a record of one-off actions and when it was last changed (which action, and the day you gave, are encrypted);
- whether a recovery key is waiting to be confirmed as saved;
- the key record: the scrypt settings, the salt and the two wrapped copies of the data key;
- when each row was made and last changed.

Names, former names, addresses, phone numbers, email addresses, letters, complaints, the list of details each one disclosed, correction text, notes, reasons and the outcome wanted are encrypted.

## Things nobody has checked

- **Browsers other than Chromium.** The content security policy, the clipboard, downloads and the way tabs tell each other about a lock or a switch were tried in Chromium only.
- **Windows.** Nothing was run there, including the paths that differ: removing a backup's working file while it is open, and putting a restored file in place without hard links.
- **Node.js 24.15.0 beyond CI.** A CI job builds the app on exactly that version, runs the unit tests and starts the server. The browser tests ran on newer Node.js 24 only.
- **Docker beyond CI.** CI builds the image, runs it as a non-root user, gets a 200 from `/healthz` and checks that a request for another host name is refused. Nobody has driven the app inside a container.
- **The real 15-minute idle limit.** Tests use short limits.
- **A real mail app**, for the mail link and the `.eml` file.
- **Development mode.** `npm run dev` loosens the content security policy (React's development build needs `eval`), and the framework's dev server may ask registry.npmjs.org for its version list when a browser connects (read from its source, not observed). Use the built app for real data.
- **The app as a whole, by anyone outside the project.** The only reviews so far are the project's own, one per milestone, in [.planning/reviews/](.planning/reviews/).

## Reporting a vulnerability

Report it privately. On the repository's page on GitHub, open the **Security** tab and choose **Report a vulnerability**. If that button is not there, open an issue that says only that you have a security problem to report and asks for a private way to send it, with no details. Please do not describe a security problem in a public issue.

Include:

- the commit you ran, and how you started the app (`npm start`, `npm run dev` or Docker);
- your operating system, Node.js version and browser;
- the steps to reproduce it, what you expected and what happened;
- what an attacker gains, and what they need to begin with (the file, the unlocked browser, a page in another tab, the network).

Use made-up details when you reproduce a problem. Do not put real personal information, yours or anyone else's, in a report, and do not send anything to a broker to prove a point.

There is no bug bounty. The project is pre-alpha: there are no supported versions, and fixes land on the main branch.
