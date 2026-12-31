# TADGS12a · Figures and search terms

## Outcome

Daily figures per account, campaign, ad group, ad and keyword, and the words people typed. The spending guard and the invoice rest on these figures, so a cost
that is missing, dropped or rounded the wrong way is money nobody sees.

## Read

- autobuild/SPEC.md: "Words", Q41.605, Q41.618, Q41.619; docs/research/advertising-wire-google.md: section 6 (it wins over the spec), `readFigures`, `readSearchTerms`, OP20
- packages/ads-wire-google/src/wire.ts: `FiguresInput`, `WireFigure`, `readSearchTerms`; src/accounts.ts (the form of an operation with stages)
- packages/ads-wire-google/test/fixtures/{readFigures,readSearchTerms}/

## Owns

- packages/ads-wire-google/src/figures.ts; packages/ads-wire-google/test/figures.test.ts

## Helpers that exist (from TADGS04a and TADGS04b): use them, write no second copy

- `src/operation.ts`: `operation<I, O>({ effect, manager?, check?, refuse?, build, read, onError? })` makes the
  `WireOperation`: `check` throws `TypeError`; `refuse` answers `Refusal { code, field, message } | null` and
  then `build` gives the harmless read of Q41.606 and `parse` the refusal (`invalid`, `not_applied`); `read`
  gets the JSON of a 2xx answer; `onError(ctx, input, error, json)` may replace an error (null: keep it);
  whatever `read` throws becomes class `unknown`, so `parse` never throws.
- `src/request.ts`: `search(ctx, query, { pageToken, maxResponseBytes, account, login, manager })`,
  `mutate(ctx, operations, { partialFailure })` (`googleAds:mutate`), `adsPost(ctx, path, body, options)`,
  `accessibleCustomers()`, `dataPost(ctx, path, body)`; `BIG_ANSWER_BYTES` 8,388,608, `IMAGE_BODY_BYTES`.
- `src/ids.ts`: `campaignId`, `readCampaignId` (`{ campaign, budget, letter }`), `letterOf`, `adGroupId`,
  `assetGroupId`, `readGroupId`, `adId`, `assetGroupAdId`, `readAdId`, `keywordId`, `readKeywordId`, `digits`,
  `resource(ctx, collection, id)`, `lastId(resourceName)`, `checkMarker`, `checkNamed(name, marker)`.
- A JSON file is imported `with { type: 'json' }`. `src/refuse.ts`: `refusal(code, field, message)`.
- `src/read.ts`: `objectAt`, `optObject`, `listAt`, `textAt`, `optText`, `digitsAt`, `numberAt` (absent: throws),
  `numberOr0`, `flagAt`.
- `src/errors.ts`: `errorOf`, `unknownError(message)`, `failuresOf(partialFailureError)` → `{ index, error }[]`.
- `src/gaql.ts`: `select({ fields, from, where, orderBy, limit })`, `quoted`, `contains`, `dayText`.
- `src/money.ts`: `toMicros`, `toMinor`, `toUnits`, `unitsToMinor`. `src/time.ts`: `checkDay`, `dayStart`,
  `dayEnd`, `daysBetween`, `localText`, `utcOf`. `src/cursor.ts`: `writeCursor(stage, token)`, `readCursor(text, stages)`.
- `test/fixtures.ts`: `fixturesOf(operation)`, `expectRequest(request, fixture)`, `responseOf(fixture)`;
  `test/fields.ts`: `unknownNames(request)`. A test that reads files starts with `// @vitest-environment node`.

## Interfaces

- `readFigures`: levels to queries after Q41.618, `ad_group` and `ad` continue with `asset_group` (ids `g<n>`, `g<n>~ad`); level `account` has the account's id.
  No filter on status: spending of removed objects counts. `spendMinor` by `toMinor`; `valueMinor` by `unitsToMinor`; `leads` is `metrics.conversions` as
  given, also a fraction. `from` after `to`, or more than 100 days (both included): `TypeError`.
- **A row without `metrics.costMicros` makes the whole answer unreadable** (`numberAt`, class `unknown`), here and in `readSearchTerms`: a missing cost is never read as 0,
  unless a page confirmed in OP20 that zeros are left out. Missing impressions, clicks, conversions and value are 0 (`numberOr0`).
- `readSearchTerms` after Q41.619, campaign ids in full form. Both: Google's page token as cursor, `BIG_ANSWER_BYTES`. The token goes only into the member `pageToken`.
- For every operation: each `build*` fixture through `expectRequest`, each `answer*` and `error*` fixture
  through `parse` with `toEqual`; `unknownNames` is empty for every built request.
- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS12a.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS12a.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- Corrections C12 to C18 (section 6 of the research document) win over this brief. Decided by the orchestrator: the limit of 100 days stays (Q41.618); the vendor error that names 31 days is noted for `WIRE_NOTES` in your report (callers should ask for at most 31 days at a time until the live check).
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).
- `toMinor` and `unitsToMinor` throw on negative, too large or broken amounts, but `parse` must never throw: such a value in Google's answer becomes a `WireError` of class `unknown`.

## Done when

- The two folders of fixtures pass, with the row that has no cost
- 300 generated pages (seeded): the sum of `spendMinor` equals the sum of the rows, each rounded half up, over both stages, each object in one stage only
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Leads (TADGS12b). Adding up over pages (the caller).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- is any spending left out, counted twice between the two stages, read as 0 when it is missing, or rounded the wrong way (0, 2, 3 digits);
- does a page that ends a stage lose rows; are removed objects in; are days those of the account's zone.
