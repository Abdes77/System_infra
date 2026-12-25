# TADGS09 · Performance Max: asset group and links

## Outcome

In a Performance Max campaign Google wants ad group and ad, with all texts and images, in one request. The contract has two
operations for that, so this package offers a side operation of its own, `createAssetGroup`, and one that links a lead form
and a phone number to the campaign.

## Read

- autobuild/SPEC.md: "Words", Q41.605, Q41.606, Q41.614 (the last three points); docs/research/advertising-wire-google.md: section 6 (it wins over the spec),
  `googleAds.createAssetGroup`, `googleAds.linkCampaignAssets`, OP1, OP14
- packages/ads-wire-google/src/wire.ts: `CreateAdGroupInput`, `CreateAdInput`, `WireOperation`; src/create/ad.ts, links.ts, address.ts
- packages/ads-wire-google/test/fixtures/{googleAds.createAssetGroup,googleAds.linkCampaignAssets}/

## Owns

- packages/ads-wire-google/src/create/asset-group.ts, src/create/campaign-links.ts, additions to src/create/links.ts; packages/ads-wire-google/test/asset-group.test.ts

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

- `createAssetGroup: WireOperation<{ group: CreateAdGroupInput; ad: CreateAdInput }, { adGroupId: string; adId: string }>`, effect `change`, one
  atomic `googleAds:mutate`. Both kinds must be `performance_max`, `group.campaignId` of letter `P` and equal to `ad.campaignId`, else `TypeError`.
  `ad.adGroupId` is not read; `group.dailyMinor` must be null; `group.targeting` and `group.bid` are the campaign's and not sent.
- Numbers of Google's page: 3 to 15 headlines, 1 to 5 long headlines, 2 to 5 descriptions of which one has at most 60 characters, at least
  one image `1.91:1` and one `1:1`, 1 to 5 logos `1:1`, a business name; the most images as the page says. Otherwise `ad_not_complete`. Ratio
  `16:9`: `not_supported`. Lead form or phone set: refusal `link_separately`.
- One asset per distinct text; the group's name holds `group.marker`, the suffix `ad.marker`; `path1`, `path2` from `ad.paths`. Order and temporary
  ids as in the fixtures. `ENABLED` only when both statuses are `active`, else `PAUSED`.
- Answer: `{ adGroupId: 'g<n>', adId: 'g<n>~ad' }` from the asset group's resource name; missing: class `unknown`.
- `linkCampaignAssets: WireOperation<{ campaignId: string; leadFormId: string | null; phone: string | null }, { ok: true }>`, effect `change`; letter `P`
  or `TypeError`; both null: `TypeError`. Two or more operations have `partialFailure: true`. A link that is there already is success; another
  failure is that error, `not_applied` only when nothing was made.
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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS09.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS09.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- The fixtures of TADGS03c win over this brief: an image of a shape the kind does not take is `ad_not_complete`; `linkCampaignAssets` with a Demand Gen campaign id is a refusal, not a `TypeError`; with the lead form alone it has no `partialFailure`. See `autobuild/reports/TADGS03c.md`.
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).

## Done when

- The two folders of fixtures pass; each number has a case just inside and just outside
- The same text as headline and description gives one asset with two links
- `createAdGroup` and `createAd` still refuse `performance_max` with `asset_group_needs_ad`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Signals, search themes, audiences and videos of an asset group.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.
Compare order, field types and numbers with the fixtures, and the numbers once with Google's page on asset groups. Check that the group cannot be made half, and that an
unknown answer is never reported as a success.
