# TADGS08 · Ad groups, ads, images

## Outcome

Search and Demand Gen campaigns get their ad groups and ads, with lead form and phone number attached, and images can be uploaded.
The landing address keeps its tracking parameters apart, so that the marker finds the ad again.

## Read

- autobuild/SPEC.md: "Words", Q41.606, Q41.614 (not its last three points), Q41.615; docs/research/advertising-wire-google.md: section 6 (it wins over the spec),
  `createAdGroup`, `createAd`, `uploadImage`, OP1, OP6, OP14, OP15
- packages/ads-wire-google/src/wire.ts: `CreateAdGroupInput`, `CreateAdInput`, `uploadImage`; src/create/campaign.ts, criteria.ts, address.ts
- packages/ads-wire-google/test/fixtures/{createAdGroup,createAd,uploadImage}/

## Owns

- packages/ads-wire-google/src/create/: ad-group.ts, ad.ts, links.ts, address.ts (add to it); src/media.ts; packages/ads-wire-google/test/: create-ad.test.ts, media.test.ts, address.test.ts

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

- `ad-group.ts`: `createAdGroup`, atomic. Demand Gen always sends `optimizedTargetingEnabled: false` (Google's own widening of the audience is on by default; interests would be hints
  only) and `audienceSetting` as OP6 says. OP6 answered no or not at all: refuse interests with `target_not_supported`. OP18 answered no or not at all (the definition and Google's help page
  count as an answer): refuse interests, ages and
  gender on Demand Gen (`target_not_supported`, `age_not_supported`, `gender_not_supported`), because they would not hold. `campaignKind` must match the letter of `campaignId` (`TypeError`); `performance_max`: refusal
  `asset_group_needs_ad`; `dailyMinor` not null: `TypeError`. Demand Gen adds `interest` targets, age and gender exclusions; other facets:
  `target_not_supported`; targets on search: `target_not_supported`. Places and languages are on the campaign and not sent.
- `ad.ts`: `createAd`. Search: `responsiveSearchAd` with 3 to 15 headlines, 2 to 4 descriptions, at most 2 `paths`. Demand Gen:
  `demandGenMultiAssetAd` with 1 to 5 headlines, 1 to 5 descriptions, a business name, 1 to 5 logos, 1 to 20 images by ratio, and
  `ad.name`. Outside these numbers: refusal `ad_not_complete`. An image of ratio `16:9` or a logo not `1:1`: refusal `not_supported`.
  `callToActionText` only if the research document lists Google's values (then from `callToAction`), else left out. Text length is not
  checked. Images on search, videos, and parts another platform uses are left out (say so for `WIRE_NOTES`).
- `links.ts`, for TADGS09 too: `leadFormLink(...)`, `callLinks(...)` as operations for a campaign or an ad group, and `isLinkThere(error)`: the
  codes of OP1. The phone is E.164; its country comes from `libphonenumber-js`; unreadable: `TypeError`.
- With a link the request has `partialFailure: true`. Answer: ad made and links made or there already: the id. The ad failed: that error,
  `outcome` `not_applied` only when every operation failed, else `unknown`. The ad made and a link failed for another reason: that error with
  `outcome: 'unknown'`.
- `address.ts`: `splitAddress(url, marker): { finalUrl: string; suffix: string }`: parameters whose name begins with `utm_` go to the suffix, in their
  order and as they are written; the rest and the `#` part stay. Not `https`, or no marker in the suffix: `TypeError`.
  `joinAddress(splitAddress(x))` holds the same parameters as `x`.
- `media.ts`: `uploadImage` (`assets:mutate`, base64 without a stack overflow on 4.7 MB, `maxRequestBytes` `IMAGE_BODY_BYTES`), and
  `export const IMAGE_LIMITS = { maxBytes: 4_700_000 } as const`. More: refusal `image_too_large`; `bytes` null or empty: `TypeError`.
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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS08.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS08.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- The fixtures of TADGS03c win over this brief: an image of a shape the kind does not take is `ad_not_complete`, not `not_supported`; the phone number is sent in national form beside `countryCode`. See `autobuild/reports/TADGS03c.md`.
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).

## Done when

- The three folders of fixtures pass; each limit has a case just inside and just outside
- An image of exactly 4,700,000 bytes builds a request under 6,291,456 bytes in under one second
- 200 generated addresses keep every parameter through split and join
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Performance Max (TADGS09). Changing or removing ads (TADGS10).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.
Compare the ad shapes with the fixtures. Look for: a Demand Gen ad group without `optimizedTargetingEnabled: false`; an answer read as success when the ad was not made; a link failure that
hides; a landing address that loses or re-encodes a parameter; a phone of another country; an ad without its marker.
