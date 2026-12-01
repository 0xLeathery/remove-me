# Contributing

Thank you for helping. The most useful contribution is a broker entry read from the company's own site, or a correction to one. This page gives the rules, the file format and how changes are checked. The project is pre-alpha; read the [README](README.md) first.

## The one rule that matters

**A broker's contact details come only from that company's own site, read by a person, with the page and the date recorded.**

- Never from memory. Never from a search result, a third-party list, a forum, another tool's database or an AI's answer.
- If you cannot open the company's page yourself and see the detail on it, the detail does not go in.
- A wrong address sends someone's personal details to the wrong place. That is why this rule has no exceptions.

**No personal information in issues, pull requests, commits or test data.** Not yours, not anyone's: no real name, address, phone number, email, reference code, screenshot of your vault or copy of a company's reply. Tests and examples use the made-up people and the `example.test` addresses described under [Development](#development).

## Adding or updating a broker

### 1. Find the company's own privacy page

Start from the company's own site and follow its own links to its privacy policy or privacy notice. Check the address bar: the page must be on the company's domain, or on a domain its policy sends you to (a form hosted by a privacy service, for example). Look for a part written for Australian residents. If there is one, use it.

### 2. What to look for

- **How it says to opt out of marketing, to get access, and to correct.** Record each kind only if the page says the company acts on it.
- **The route for each:** an email address, a postal address, a web form. Record every route the page gives for requests.
- **Whether a route is for requests or is a general privacy contact.** If the page gives an address only as a general contact (a Privacy Officer, a Data Protection Officer), you may list it, and the entry must say so in `limits`.
- **What the company says it needs** to find someone, and **how long it says it takes**, if the page says.
- **Limits a person should know before sending:** an overseas postal address, a fee, data the route does not cover.
- **The page's own date** ("last updated"), for `method`.

### 3. Read the form without submitting it

Open the form and read it. **Type nothing into it and submit nothing.** Do not solve a CAPTCHA, ask for a verification code or create an account. Record:

- the form's address;
- each field's label exactly as the form shows it, in the form's order, and whether the form marks it as required;
- anything a person should know before starting, as a `form_note` (it asks which right is being exercised, it sends a verification link, it has a CAPTCHA).

If the form shows later steps only after something is submitted, record the first step and say in the note that the later steps have not been recorded. If you did not read the fields at all, leave `form_fields` out: the app then says the fields are not recorded.

### 4. What never to record

- Anything you did not see on the company's own site.
- More than the page says. Write "the policy gives this address for its Privacy Officer", not "send requests here", unless the page says that. Earlier reviews sent entries back for notes that said slightly more than was read.
- A guess about which form takes which kind of request. Use `kinds` only where the page says.
- Anything personal: what you would type into the form, a code sent to you, a reply you received.
- Anything behind a login.

### 5. Write the file

One file per broker and country: `registry/brokers/<slug>.yaml`. Australian entries end in `-au`. This example is the made-up broker the tests use (`test-fixtures/registry/brokers/example-forms-au.yaml`), with notes added. It is not a real company.

```yaml
slug: example-forms-au            # also the file's name
name: Example Forms Co            # the name people know
legal_name: Example Forms Pty Ltd # optional; the name letters are addressed to
domains: [forms.example.test]
category: marketing
jurisdictions: [AU]
channels:
  - type: web_form
    url: https://forms.example.test/opt-out
    kinds: [stop_marketing]       # this form takes only this kind
    form_note: The form asks which right you are exercising. Choose the one about marketing.
    form_fields:                  # in the form's order, labels as shown
      - { label: First name, value: first_name, required: true }
      - { label: Middle name, value: middle_name, required: true }
      - { label: Last name, value: last_name, required: true }
      - { label: Email, value: email, required: true }
      - { label: Country of residence, value: country, required: true }
      - { label: Street address, value: address_line1 }
      - { label: Apartment or unit, value: address_line2 }
      - { label: Suburb, value: locality }
      - { label: State, value: region }
      - { label: Postcode, value: postcode }
      - { label: Anything else, value: none }   # nothing from the profile fits
  - type: web_form                # a second form; its fields were not read
    url: https://forms.example.test/correct-my-details
    kinds: [correction]
  - type: email
    address: privacy@forms.example.test
    kinds: [access, correction]
  - type: post
    address: |
      Example Forms Pty Ltd
      PO Box 99
      Sydney NSW 2000
    kinds: [access]
honours: [stop_marketing, access, correction]
verification:
  status: verified
  last_verified: 2026-12-01       # the day you read the page
  source_url: https://forms.example.test/privacy
  method: Not read anywhere. A test fixture, not a real company.
```

In a real entry, `method` is one sentence on how the details were read, for example: "Read in a browser from the company's own Australian privacy policy (last updated 3 August 2026). The form's fields were read from the form itself the same day; nothing was submitted."

### Field reference

The schema is [src/lib/registry/schema.ts](src/lib/registry/schema.ts). It is strict: an unknown field is an error.

| Field | Required | Allowed values |
|---|---|---|
| `slug` | yes | Lower-case words joined by hyphens. The file is named after it. No slug twice |
| `name` | yes | Text |
| `legal_name` | no | Text. Verified entries only |
| `domains` | yes | One or more domains. No domain twice among entries that share a jurisdiction |
| `category` | yes | `people_search`, `marketing`, `financial`, `recruitment`, `risk_mitigation`, `business_contacts`, `property` |
| `jurisdictions` | yes | One or more codes, for example `[AU]` |
| `channels` | verified: at least one | See below. Not allowed on an unverified entry |
| `honours` | verified: at least one | `stop_marketing`, `source`, `access`, `correction`. Not allowed on an unverified entry |
| `identifiers_needed` | no | One or more of `name`, `email`, `phone`, `address`, `date_of_birth`. Verified only |
| `expected_days` | no | A positive whole number: the days the company says it takes. Verified only |
| `limits` | no | A list of sentences shown to the person before they prepare a request. Verified only |
| `notes` | no | Text: what the page says, and what this entry did not read. Verified only |
| `verification` | yes | Verified: `status: verified`, `last_verified` (`YYYY-MM-DD`), `source_url` (https), `method` (text). Unverified: `status: unverified`, `origin` (text) |

Channels, each with a `type`:

| Type | Fields |
|---|---|
| `email` | `address` (an email address); `kinds` (optional) |
| `post` | `address` (the postal address, one line per line, in any country); `kinds` (optional) |
| `web_form` | `url` (https); `form_fields` (optional, at least one when present); `form_note` (optional); `kinds` (optional) |

- **`kinds`** is the subset of the entry's `honours` that this channel takes, each kind once. Leave it out and the channel takes every kind the entry honours. The check refuses a kind that `honours` does not list, an honoured kind that no channel takes, and two web forms that could take the same kind.
- **`form_fields`** entries have `label` (as the form shows it), `value` and `required` (`true` or `false`; `false` when left out). `value` says which of the person's details goes in the field: `first_name`, `middle_name`, `last_name`, `full_name`, `email`, `phone`, `address` (one line), `address_line1`, `address_line2`, `locality`, `region`, `postcode`, `country` (the country the person lives in) or `none` (nothing from the profile fits: a comments box, a choice, a consent tick). A middle name is given to a form only when the field is marked required.
- **`form_note`** is one line of plain text, 300 characters at most, with no link, no bare domain (`example.com`), no email address and no markup. Keep it to what a person needs before starting the form.

### Verified and unverified entries

A **verified** entry has contact details read from the company's own site and says where, when and how. Only verified entries can be used to prepare a request.

An **unverified** entry is a name to check and nothing more: `slug`, `name`, `domains`, `category`, `jurisdictions` and `verification` with `status: unverified` and an `origin`. It may not carry a channel, a note or any other claim, and its `name` and `origin` may hold no email address, web address or phone number (a brand that is itself a domain, like `411.com`, is fine as a name). `registry:check` refuses each of these. The 59 `us-*` files are of this kind. To promote one, read the company's site and rewrite the entry as a verified one.

### 6. Run the check

```bash
npm run registry:check
```

It checks every file against the schema, that each file is named after its slug, that no slug is used twice and that no domain is used twice within one country. It prints every problem it finds, or a line that begins `Registry OK: 72 brokers, 1 rule pack`. CI runs it too. The app reads the registry once when it starts, so restart it to see your change.

### 7. Update the tests that pin the registry

The shipped registry is pinned on purpose, so that a contact detail cannot change without a test changing with it. When you add or change a verified entry, update:

- `src/lib/registry/__tests__/load.test.ts`: the list of verified slugs and their `last_verified` date, the list of email addresses, the list of web forms and postal addresses, and the counts (13 verified, 59 unverified, 72 in all);
- `e2e/support/app.ts`: `VERIFIED_BROKERS` and `VERIFIED_EMAILS`;
- `e2e/registry-check.spec.ts` and `e2e/requests.spec.ts`, where they state the counts.

Run `npm test`. A unit test also checks that every kind each verified entry lists can really be prepared.

### Reporting a change without writing the file

Open an issue with the form "A broker changed its process" or "Add a broker". Give the company, the page on its own site that shows the detail, where on the page it is, and the date you read it. No personal information.

## Never call an Australian request a deletion

Australian law gives no general right to have personal information deleted. The app's requests are APP 7 (stop using and disclosing my details for direct marketing, and name the source), APP 12 (access) and APP 13 (correction). In code, copy, letters, entries and documents, never present a request as a deletion.

`honours` may contain only `stop_marketing`, `source`, `access` and `correction`, and only the kinds the company's page says it acts on. There is no deletion kind. `source` has no request of its own: the stop-marketing letter already asks for the source. A note may name a company's own page by its own title, such as "Request Removal", because that is what the page is called.

## Development

- **Node.js 24.15 or later.** `npm install`, then `npm run dev` for the development server on http://127.0.0.1:3000. No environment variables are needed.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm run registry:check`, `npm test` (unit tests), `npm run build`, and `npm run e2e` (builds, then drives the app in Chromium; run `npx playwright install chromium` once first). CI runs all of them, builds and starts the Docker image, and builds and starts the app on exactly Node.js 24.15.0, on every pull request.
- **The link check.** `scripts/registry-links.mjs` asks each verified entry's source page, form links and the rule pack's source pages whether they still answer. It is the only code in the project that contacts companies' sites, so it runs only from its own workflow ("Registry links", weekly, or by hand from the Actions tab), never from the tests or the ordinary CI. Its own tests use a server on 127.0.0.1. Do not point it at the real registry from your machine.
- **Test people.** The only identities that may appear in tests are the made-up ones in `e2e/support/app.ts`: Zebediah Quartermaine (`zeb.quartermaine@example.test`, 12 Banksia Street, Paddington QLD 4064) and Marigold Quartermaine (`marigold.q@example.test`). Their phone numbers are in the range reserved for fiction. Use them; do not invent others and never use a real person.
- **Test brokers.** `test-fixtures/registry/brokers/` holds two made-up companies on `example.test`. Tests of behaviour use those, so they do not move when a real entry does. They are never shipped.
- **Tests never contact a real site.** Nothing is ever sent to a broker. No test opens a company's form or the regulator's pages. The browser tests run against 127.0.0.1 with a temporary data folder.
- **Evidence.** A checklist item is shown with a screenshot or a log from the real screens, written to `.evidence/<milestone>/`. That folder is ignored by git.
- **Rules for code.** Personal data is stored only inside the encrypted vault: none in logs, browser storage, page addresses or requests to anyone else. No cloud accounts in the core: no hosted database, job service, mail API or required AI key. `extras/` holds parked modules outside the build; do not import them from `src/`.
- **Where things are.** `src/app/` pages; `src/lib/vault/` and `src/lib/crypto/` the vault; `src/lib/security/` and `src/proxy.ts` the request guard and headers; `src/lib/requests/` letters, complaints and the rules for what can follow what; `src/lib/registry/` the registry loader and schema; `registry/` the broker files and the rule pack; `e2e/` browser tests. The state of every part is in [.planning/STATE.md](.planning/STATE.md).

## How changes are reviewed

Features in this project are built in milestones, each as one wave:

1. A written brief in `.planning/briefs/`, with a runtime checklist and a "done when".
2. Built test-first, with evidence for each checklist item taken through the real screens.
3. A verifier (who runs it and tries to break it) and a reviewer (who reads it against the brief and the project's standards) check the same tree at the same time.
4. One fix round, for Critical and Important findings only. Minor findings are recorded in `.planning/reviews/` and fixed later in batches.
5. Both re-check their own items against the fix, with one run of the full test suite.

Small changes do not need all of it. A config change, a wording fix or an edit of a few lines in one file is made directly, with the tests it affects. A registry entry is checked against the page it names: expect the reviewer to open `source_url` and compare.

## Commits and pull requests

- [Conventional commits](https://www.conventionalcommits.org/): `type(scope): what changed`, for example `fix(registry): keep four form notes to what the forms and pages showed`. The types used most are `feat`, `fix`, `test`, `docs` and `chore`.
- One logical change per commit. A new broker entry and the tests that pin it belong together.
- Open pull requests against `master`. The project's licence is [MIT](LICENSE).
