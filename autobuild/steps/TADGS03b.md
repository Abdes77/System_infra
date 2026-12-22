# TADGS03b · The fixtures of errors and reading

## Outcome

The shapes of Google's answers and of our requests for errors, accounts, structure and targets stand as
fixtures, written from Google's pages by you, who will not write the code. TADGS04b, TADGS05 and TADGS06 must satisfy them.

## Read

- autobuild/SPEC.md: "Words", Q41.604 to Q41.612, Q41.628
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), section 3 (the operations below), 4, 5
- packages/ads-wire-google/src/wire.ts; test/fixtures.ts, test/fields.ts (the form); the export lines of src/ids.ts
- Google's pages it names, when a shape is not clear from it

## Owns

- packages/ads-wire-google/test/fixtures/{errors,listAccounts,getAccount,listObjects,getObject,findByMarker,findTargets}/
- test/fixtures.ts, fields.ts, fixtures.test.ts, extract-fields.mjs, v26-fields.json: corrections only, never to compare less, each named in the report

## The fixtures, at least

- `errors/error-<name>.json`, `input` null: one for every class and every row of the table in Q41.607, for Google Ads and
  Data Manager; with several errors (the first that is not `invalid` decides class, code, message and field alike; all
  `invalid`: the first); `retryDelay` as `"3.5s"`; header `retry-after`; a policy finding with topics; a message with the token `ya29.invented`
  in it (cut out), with control characters, longer than 1,000 characters; an HTML 502; an empty 403.
- `listAccounts`: the four turns of Q41.610 (ids, a client, a manager, its clients), a skipped account. Cursor stages: `account` with the token
  `<ids left, comma separated>`, `clients` with `<manager>:<last id>:<ids left>`.
- `getAccount`, `findTargets` (place with and without country, interest), `getObject` (all four kinds, an asset group,
  its ad, nothing found), `listObjects` (each kind; whole account and one parent; the asset group turn; a shared
  budget; a foreign campaign kind `O`; an unknown status; every review value), `findByMarker` (campaign, ad group, ad; an asset group by its name; an asset group's
  ad by its suffix; a removed one).
- Cursor stages of `listObjects` and `findByMarker`: `campaign`, `ad_group`, `ad`, `asset_group`, each with the last id as token (`0` for the first page of a second stage), and
  `keyword` with Google's page token. Ad groups go on from `ad_group` to `asset_group`, ads from `ad` to `asset_group`.

- Query forms, the same in fixtures and code: text in single quotes; not removed is
  `<object>.status != 'REMOVED'`; days `segments.date BETWEEN '<from>' AND '<to>'`; a parent `campaign.id = 111`;
  a page `ORDER BY <object>.id LIMIT 500` and `<object>.id > <last>`; a marker in a name
  `campaign.name LIKE '%[[]abcdefgh2345[]]%'`, in an ad `ad_group_ad.ad.final_url_suffix LIKE '%abcdefgh2345%'`.
  Asset groups: kind `ad_group` searches `asset_group.name`, kind `ad` searches `asset_group.final_url_suffix` (the name holds only the group's marker).
- Ids are in the forms of Q41.605; a campaign for which Google names no budget has `0` as budget part and `dailyMinor` null.
- The review of a campaign and an ad group is `unknown`; of a keyword it comes from `ad_group_criterion.approval_status`.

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

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS03b.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS03b.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most two full runs. A second one is due when the first failed, or when code changed after it. If the second fails only on a
  test outside this package that passes when run alone, stop: report `STATUS: BLOCKED` with the test's name and both results.

## Done when

- The folders above each have a `build`, an `answer` and an `error` fixture (`errors` only `error-*`), each with page and date, and the cases above
- `pnpm test packages/ads-wire-google` passes (no unknown name)
- The report lists each shape marked `confirmed: false` and why
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Anything under `src/`; fixtures of changing operations (TADGS03c) and of figures, leads, results (TADGS11).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Open Google's pages and compare each fixture's shape with them, not with the research document alone. Check
the expected `answer` of each against Q41.605, Q41.607, Q41.610 to Q41.612 and the contract's comments.
