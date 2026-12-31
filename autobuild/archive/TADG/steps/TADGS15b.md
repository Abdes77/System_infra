# TADGS15b · Harden: attacks by someone who did not build it

## Outcome

The finished package was attacked by you, who did not see it built, and what broke is repaired. Each finding is a named test, so it cannot come
back. This package decides what is sent with a customer's credential and money, and it reads bytes from outside.

## Read

- autobuild/SPEC.md: "Words", Q41.604 to Q41.626 (what must hold), "Corrected in this run"; section 6 of docs/research/advertising-wire-google.md (it wins)
- packages/ads-wire-google/src/** whole (about 2,500 lines); packages/ads-wire-google/src/wire.ts for the promises of `build` and `parse`; test/fixtures.ts, test/conformance.test.ts
- packages/egress/src/request.ts lines 1 to 60 (what the gate refuses). Do not read the builders' reports before your own list of attacks stands.

## Owns

- packages/ads-wire-google/test/attacks.test.ts (new); repairs anywhere in packages/ads-wire-google/src with the smallest change; test/vendor-words.test.ts; test/imports.test.ts only to
  make it stricter (try to get a connection, a clock or a random value past it)

## What to attack

- **Another account.** Ids, places, forms, images, cursors, page tokens with `/`, `..`, `~`, `%2F`, `customers/…`, line breaks, digits of other scripts; objects instead of texts
  (`toString`), getters that change between two reads; a request that passes `accountOf` and touches a second account.
- **Query text.** Every input that reaches a query: quotes, backslashes, brackets, `%`, keywords of the language, NUL, a lone surrogate, 100,000 characters.
- **Money.** Every amount at 0, 1, 2^53 − 1, a fraction, NaN, negative, as text; 0, 2, 3 and 6 digits; months and days at the edge (31 December, 29 February,
  the hour that comes twice); a refused limit that is dropped instead.
- **Answers.** Huge, deeply nested, `__proto__` and `constructor` members, wrong types at every member (generate it from the answer fixtures: replace each member in turn by null,
  a number, a text, a list, an object), counts that do not match, ids of another account in an answer, a success status with an error inside, an error status
  with a success inside. `parse` never throws, never takes over 200 ms, and never says "done" or `not_applied` without ground.
- **Personal data and secrets.** Plain e-mail, phone, form key, access token in any error, message, `field`, cursor, and in any request
  except the form key in `createLeadForm`'s `webhook.googleSecret`, where Google wants it.
- **The notification.** `verify` and `read` with 1,000 generated bodies; a key inside a visitor's text; a doubled member; other encodings of the same JSON.
- **Determinism.** The same input gives the same bytes after 100 other calls; no state in the module; frozen inputs.

Each finding: a test `attack: <what>` that fails before the repair, then the repair. Attacks that found nothing stay as tests too, as few and as fast as
they can be (the whole file under 5 s; seeded generators, the seed printed).

`test/vendor-words.test.ts`: every entry of `src/vendor/words.json` is a word `tools/checks/no-crm-code.mjs` would refuse and is used in `src`. If the file is
empty and unused, remove it and this test, and say so.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS15b.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS15b.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- Open from TADGS15a: `linkCampaignAssets` accepts a link name of another account in the answer (see `autobuild/reports/TADGS15a.md`).
- Open from TADGS10 (low): a keyword text of the form `customers/<number>` or `customers/<number>/…` makes `accountOf` throw, so a whole list is not sent (it fails safe). Decide whether such one text is refused per entry (`keyword_not_valid`) before sending; never loosen `accountOf`.
- Open from TADGS08 (very low): `splitAddress` accepts a trailing control character other than white space.
- Open from TADGS05 (low): a `listAccounts` cursor that was cut or changed but still holds whole numbers is read as a shorter or different list and does not throw. Decide whether `src/cursor.ts` gets a check sum (it is yours here); if not, say why in the report.

## Done when

- `pnpm test packages/ads-wire-google/test/attacks.test.ts` passes and has at least one test for each of the seven groups
- The report has a table `Findings`: what, how serious (high, medium, low), the test, the repair; or "none" per group with what was tried
- No finding of medium or high is open; the public exports and `src/wire.ts` are unchanged
- `pnpm test packages/ads-wire-google/test/conformance.test.ts --reporter=default` still prints `KAD14 33 of 33 operations (100 %)`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

New operations, a second opinion on the spec's decisions (write it under `For the chain session:`).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- are the repairs right and small, and does each finding's test fail without its repair (take one out and see);
- three attacks of your own that are not in the file, on `accountOf`, on `setBudget` and on `sendResults`;
- every "none": was the attack really tried, and does its test assert something.
