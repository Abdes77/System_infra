# TADGS07 · Creating a campaign

## Outcome

One request creates budget, campaign and targeting together or not at all, always paused, always with an end day, with people in
the chosen places only, and with nothing Google would write or widen by itself. What Google cannot do, or what is not
safe, is refused with a reason before anything is sent. This request decides what a customer's money can be spent on.

## Read

- autobuild/SPEC.md: "Words", Q41.606, Q41.609, Q41.613, "Decisions taken by default"; docs/design/part-41.md section 4.2 (first table)
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), `createCampaign`, `setBid`, OP2, OP4, OP5, OP8, OP9, OP12
- packages/ads-wire-google/src/wire.ts: `CreateCampaignInput`, `WireTargeting`, `WireBid`; src/accounts.ts (the form); packages/ads-wire-google/test/fixtures/createCampaign/

## Owns

- packages/ads-wire-google/src/create/: campaign.ts, criteria.ts, settings.ts, bid.ts; src/vendor/languages.json; packages/ads-wire-google/test/create-campaign.test.ts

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

- `campaign.ts`: `createCampaign`; operations budget (`-1`), campaign (`-2`), criteria in the order places, excluded places, languages, ages,
  gender, negative keywords. The id comes from the two resource names of the answer; one missing: class `unknown`.
- `settings.ts`: Q41.613's three constants (`PRESENCE` for both directions; only Google's own search pages; the automatic settings of
  OP4 per kind, all `OPTED_OUT`), the political declaration, and per kind the campaign's fields. `paymentMode` is never sent. Demand Gen always sends
  `demandGenCampaignSettings.upgradedTargeting: false`: with true, Google's default, places and languages are the ad group's and the campaign's would limit nothing.
- Open points answered no, or not at all. OP5: `PRESENCE` is sent for every kind, also unconfirmed; without it Google's default reaches people outside the places, so it is
  never left out. Only when a page says that a kind cannot take it: refuse that kind, `kind_not_supported`, with a line under `For the chain session:`. OP9: refuse an
  age limit `age_not_supported`, a gender `gender_not_supported` on that kind; never drop the limit. OP17 (Google refuses false): refuse `demand_gen` as
  `kind_not_supported`. OP19: refuse negative keywords on Demand Gen, `keyword_not_supported`.
- `bid.ts`, for TADGS10 too: `bidOf(letter, bid, digits): { fields: JsonObject; mask: string[] } | Refusal`. `max_clicks`: `targetSpend`, with
  `cpcBidCeilingMicros` when `maxClickMinor` is set; refused `bid_not_supported` on Performance Max, and on Demand Gen if OP8 says Google
  refuses it. `max_conversions`: `maximizeConversions`. `target_cost`: `maximizeConversions.targetCpaMicros` on search and Performance Max,
  `targetCpa.targetCpaMicros` on Demand Gen. `maxClickMinor` with another strategy: refused. `target_cost` without `targetMinor`: `TypeError`.
- `criteria.ts`: `campaignCriteria(...)`, and for TADGS08 `ageExclusions(ageMin, ageMax): string[] | Refusal`, `genderExclusions(gender): string[]`,
  `isKeyword(text)` (1 to 80 characters, at most 10 words). An age limit off Google's steps: `age_not_supported`; `ageMin` above 18 also
  excludes `AGE_RANGE_UNDETERMINED`. `female` excludes `MALE` and the reverse; people of unknown gender stay in (a `- TADGS07:` line).
  Search and Performance Max have the exclusions on the campaign, Demand Gen on the ad group. A radius: micro degrees, km, only on
  search and not excluded.
- `targeting.targets` of facet `interest` on Demand Gen are accepted and left to the ad group, as are its ages and gender; both are still checked here.
- Refusals, the first that fits in this order: `kind_not_supported`, `local_services_not_supported`, `political_not_supported`,
  `places_required`, `radius_not_supported`, `target_not_supported`, `age_not_supported`, `gender_not_supported`,
  `language_not_supported` (not on search, where languages are left out), `bid_not_supported`, `keyword_not_supported`, `keyword_not_valid`. Categories other than `political` change nothing here (say so for `WIRE_NOTES`).
- `TypeError`: `dailyMinor` null, not whole or below 1; `startDay` after `endDay`; name without its marker; a place id that is no number.
- `vendor/languages.json`: BCP 47 (lower case) to Google's number, typed from Google's table of language codes; looked up exactly, then by
  the base language (`en-US` → `en`).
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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS07.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS07.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- Decided by the orchestrator: while OP6 (`userInterest` on a Demand Gen ad group) is unconfirmed, `createCampaign` refuses `interest` targets on Demand Gen too, `target_not_supported`, so that no paused campaign is left whose ad group is then refused. If a TADGS03c fixture says otherwise, the fixture is corrected and named in the report. Write one line in `docs/DECISIONS.md`.
- The fixtures of TADGS03c win over this brief: a gender limit also excludes people of unknown gender (see "Later briefs" in `autobuild/reports/TADGS03c.md`). No input leads to `gender_not_supported`, so it needs no code path.
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).

## Done when

- Every fixture of `createCampaign` passes; each refusal has a test in which the later ones apply too
- A generated test over 500 inputs (seeded): every request that is no refusal has one budget with `explicitlyShared: false`, a `PAUSED` campaign,
  an end, a positive place, the declaration, no `paymentMode`, `upgradedTargeting: false` on Demand Gen, and the amount of the input
- Amounts are right for USD, JPY (0 digits) and KWD (3 digits)
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Ad groups and ads (TADGS08, TADGS09); changing a bid (TADGS10, with your `bid.ts`).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can any input make a campaign that runs at once, without an end, worldwide (Demand Gen: is `upgradedTargeting: false` always sent), on a shared budget, or on pay per conversion;
- is every amount right for 0, 2 and 3 digits; does `maxClickMinor` never get lost silently;
- does any combination drop a limit of the input (place, age, gender, language, negative keyword) without a refusal or a note;
- are all of Google's automatic texts, pages, images and videos off for each kind: open Google's page for this one.
