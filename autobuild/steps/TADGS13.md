# TADGS13 · Conversions and results, hashing

## Outcome

Customers won are reported back to Google, so that its bidding looks for more like them. This is the one place where personal data
leaves: e-mail and phone go out only as SHA-256, normalised as Google asks, and only when no click id is there.

## Read

- autobuild/SPEC.md: "Words", Q41.606, Q41.623 to Q41.625; docs/research/advertising-wire-google.md: section 6 (it wins over the spec), the three operations, OP10, OP13
- packages/ads-wire-google/src/wire.ts: `WireResult`, `SendResultsInput`, `SendResultsOutput`; src/keywords.ts if it is there (errors put back by index)
- packages/money/src/currencies.ts: the list of currencies without two digits; packages/server/src/inbox/leads-resolve.ts lines 70 to 85 (how the
  repository normalises a phone); packages/ads-wire-google/test/fixtures/{listConversions,createConversion,sendResults}/

## Owns

- packages/ads-wire-google/src/conversions.ts, src/results.ts, src/hash.ts, src/vendor/currency-digits.json; packages/ads-wire-google/test/results.test.ts, test/hash.test.ts, test/conversions.test.ts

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

- `hash.ts`: `hashedEmail(value: string): string | null`, `hashedPhone(value: string): string | null`: lower-case hex of SHA-256 (`@noble/hashes`). E-mail: all white
  space out, lower case, exactly one `@` with text on both sides, and for `gmail.com` and `googlemail.com` dots and everything from `+` out of the part before
  `@`. Phone: `libphonenumber-js`, valid, E.164; a number without `+` is unreadable (there is no country to guess from). Unreadable: null.
- `conversions.ts`: `listConversions` (type `UPLOAD_CLICKS`, `ENABLED`, pages by id); `createConversion`: category `QUALIFIED_LEAD` or `CONVERTED_LEAD`, `ONE_PER_CLICK`,
  window 90 days, `primaryForGoal` true for `qualified`, false for `won`, value from each result (`alwaysUseDefaultValue: false`).
- `results.ts`: `sendResults`, shape as in the fixtures (`accountType`, not the deprecated `product`).
  - **How many (`autobuild/CHAIN_E.md` difference 11; it wins over the 300 of Q41.603 and Q41.624).** `export const MAX_RESULTS` is the largest multiple of 50, at
    most Google's 2,000 events, of full entries that fits `BODY_BYTES`. Measure it: every optional member of `WireResult` filled at its largest (key and click id at
    their limits, the largest safe value in a currency with 3 digits, consent granted), once with a click id, once with e-mail and phone; the larger event counts. The test
    `measured: the largest sendResults body fits the gate` proves that `MAX_RESULTS` such entries fit and 50 more do not (or that it is 2,000), and prints
    entry size and number (seen with `pnpm test packages/ads-wire-google/test/results.test.ts --reporter=default`; the usual reporter hides printed lines). The entries are those of the
    `build-full-*` fixtures: key 100, click id 200, `valueMinor` 9007199254740991 in `KWD`, consent granted; take that definition, not another. Put number and test name into a `- TADGS13:` line and into the report under `maxResults:`.
  - More than `MAX_RESULTS` results or none: `TypeError`; an `at` that is no instant: `TypeError`. So that the measure holds for any text, the limits 100 and
    200 below count the bytes the value takes as JSON text (UTF-8, escapes included); for plain characters that is their number.
  - Refused before sending, the first that fits: `not_supported` (`lost`), `key_too_long` (over 100), `in_future`, `too_old` (more than 90 days before `ctx.now`),
    `currency_not_valid` (not three capital letters), `click_id_too_long` (over 200, the one that would be used), `no_match_key`. Class `invalid`, `not_applied`, `field` the member's name.
  - One match key: the first present of `gclid`, `gbraid`, `wbraid`; else hashed e-mail and phone, both when both are readable. Click ids of other platforms,
    `platformLeadId` and an unreadable e-mail are left out.
  - Value: `toUnits` with the digits of its currency: `ctx.currencyDigits` when `currency` is null or `ctx.currency`, else `vendor/currency-digits.json` (only the
    currencies without two digits; a test compares it with `packages/money/src/currencies.ts`). `valueMinor` null: neither value nor currency.
  - Consent: `granted` sends `adUserData` and `adPersonalization` as `CONSENT_GRANTED`; `unknown` leaves `consent` out.
  - Nothing left to send: the read of Q41.606, and the answer lists the refusals. Otherwise 200: every sent result has `error: null`.
  - A 400 whose violations name events (OP13): each named result `invalid`, every other sent one `not_processed`, class `rate`, `retryAfterMs` null,
    `not_applied`. A violation that names no event, or any other error: on the whole answer.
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
Rule 14 of the builders: use `@noble/hashes` and `libphonenumber-js`; write no own SHA-256 or phone parser.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS13.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS13.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `src/errors.ts` does not know corrections C15 and C16 yet: add them here (in the table or in `sendResults`, as section 6 says) with tests; the file is yours for that.
- Corrections C12 to C18 (section 6 of the research document) win over this brief. Decided by the orchestrator: the key limit stays 100 and unknown consent stays left out (Q41.624); your report asks for two `WIRE_NOTES` lines: Google's Help names 64 characters for a transaction id in a website tag, so callers keep keys within 64; and with unknown consent the account's own default applies, while Google advises "denied".
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).

## Done when

- The three folders of fixtures pass; `john.smith@EXAMPLE.COM` begins `8e621e3d0368`, `+18005550199` begins `78724165620b`
- `MAX_RESULTS` is measured, not taken from the spec: the test `measured: the largest sendResults body fits the gate` passes
- Over 500 generated results (seeded) no built request, error or message holds an e-mail or phone in the clear, URL-encoded, in base64 or in
  hexadecimal; test name: `personal data: no plain e-mail or phone in a built request`
- Every input result has one answer in its place with its `key`, also when the same key comes twice
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Which results are sent and when, consent rules (TADC). Reading Google's later diagnostics.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can an e-mail or a phone leave in the clear or in a reversible form: in the body, a header, the address, an error, `field`;
- is consent ever claimed that was not given; is personal data sent although a click id was there;
- is a result that Google did not process ever answered as sent, or the reverse, for every error fixture;
- are the values right in a currency other than the account's;
- measure the largest entry yourself: is `MAX_RESULTS` the largest multiple of 50 that fits, for any input that is not refused.
