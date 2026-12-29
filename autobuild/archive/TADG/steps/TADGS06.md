# TADGS06 · Structure, and finding by marker

## Outcome

What runs in an account can be read in one common form: campaigns, ad groups, ads, keywords, and Performance Max asset groups as
both. The spending guard counts from this, so a campaign that is missing or read as paused is money nobody watches. After
a lost answer the server finds its own object again by the marker.

## Read

- autobuild/SPEC.md: "Words", Q41.605, Q41.611; docs/design/part-41.md section 14.2, "Rules. One operation…" (unknown readings)
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), `listObjects`, `getObject`, `findByMarker`, OP7
- packages/ads-wire-google/src/wire.ts: `WireObject` and the three operations; src/accounts.ts (the form); packages/ads-wire-google/test/fixtures/{listObjects,getObject,findByMarker}/

## Owns

- packages/ads-wire-google/src/objects.ts (split into src/objects/*.ts if it passes 350 lines), src/create/address.ts (`joinAddress` only);
  packages/ads-wire-google/test/objects.test.ts, test/address.test.ts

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

- `listObjects`, `getObject`, `findByMarker` after Q41.611. Every query that names a campaign, or an object's parent campaign, also
  reads `campaign.campaign_budget` and `campaign.advertising_channel_type`, because the campaign's id holds both; no budget: `0`.
- Stages of the cursor: `ad_group` then `asset_group` for ad groups; `ad` then `asset_group` for ads; `campaign`; `keyword` with Google's page
  token. With a parent campaign of letter `P` only the asset groups, of another letter only the ad groups; a parent ad group
  `g<n>` only that asset group. A campaign with a `parentId` is a `TypeError`. A page with 500 rows is followed by one after its last id; a
  shorter page by the next stage or by null.
- `findByMarker`: in the `asset_group` stage kind `ad_group` searches `asset_group.name`, kind `ad` searches `asset_group.final_url_suffix`. The name holds only the
  group's marker, so an ad searched by name would never be found again after a lost answer, and would be sent twice.
- Keywords: `keyword_view` or `ad_group_criterion` as the fixture says, only `KEYWORD`, not negative; `maxResponseBytes` `BIG_ANSWER_BYTES`.
- `dailyMinor`, `lifetimeMinor`, `sharedBudgetId`, `endDay` only on campaigns, else null. `sharedBudgetId` when `explicitly_shared` or
  `reference_count` above 1. An amount that is not there or cannot be read is null, never 0. `endDay` is the day part of
  `end_date_time`; no end: null.
- Unknown status: `active`. Unknown review: `unknown`. A campaign's and an ad group's review is `unknown`; a keyword's comes from
  `approval_status` (`APPROVED`, `DISAPPROVED` → `rejected`, `PENDING_REVIEW` and `UNDER_REVIEW` → `pending`).
- An asset group is the item of `ad_group` with id `g<n>` and of `ad` with id `g<n>~ad`; its review from `primary_status` and reasons
  (`ASSET_GROUP_DISAPPROVED` rejected, `ASSET_GROUP_LIMITED` limited, `ASSET_GROUP_UNDER_REVIEW` pending, `ELIGIBLE` approved).
- `src/create/address.ts`: `joinAddress(finalUrl, suffix: string | null): string` puts the suffix back as query parameters, before a `#`; TADGS08
  adds `splitAddress` as its inverse.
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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS06.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS06.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).
- Read the choices listed in `autobuild/reports/TADGS03b.md` (asset groups, ads without a name) and test yourself what it leaves to unit tests: a full page of 500 rows with its last id as next cursor, and answers the wire cannot read.

## Done when

- The three folders of fixtures pass, with a case for each status and review value and for each stage and its end
- `findByMarker` of kind `ad` finds an asset group's ad by `final_url_suffix`, also when the group's name holds another marker
- `getObject` finds a campaign by its number when budget or letter in the asked id are old, and gives the id as it is now
- `findByMarker` gives removed objects too; a marker in another form throws
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Changing anything (TADGS10). Figures (TADGS12a).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.
Look above all for spending the guard would not see: a campaign kind that is filtered out, a budget read as 0, an unknown
status read as paused, a page that ends early, an asset group that no stage reaches. Check the review values against the spec.
