# TADGS04a · Ids, amounts, days, query text, cursors

## Outcome

The small value functions every operation uses. They decide what may stand in an address, a resource name or a query,
and how money is turned into Google's millionths, so an error here is a wrong amount or another customer's object.

## Read

- autobuild/SPEC.md: "Words", Q41.604 (ids), Q41.605, Q41.609, Q41.611 (the marker and cursor lines)
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), OP11, OP16, and `### listObjects`
- packages/ads-wire-google/src/wire.ts: `WireContext`; packages/money/src/fiscal.ts or the file that holds `localDay` (the
  style of calendar arithmetic without a clock)

## Owns

- packages/ads-wire-google/src/: ids.ts, money.ts, time.ts, gaql.ts, cursor.ts, vendor/words.json
- packages/ads-wire-google/test/: ids.test.ts, money.test.ts, time.test.ts, gaql.test.ts, cursor.test.ts

## Interfaces

A wrong value is a `TypeError` whose message names the member, never the value.

- `ids.ts`. A number is `/^[1-9]\d{0,18}$/`. `digits(value, what): string` checks and returns it.
  - `type CampaignLetter = 'S' | 'P' | 'D' | 'O'`; `letterOf(channelType: string)`: `SEARCH`, `PERFORMANCE_MAX`, `DEMAND_GEN`, else `O`;
    `letterOfKind(kind: WireCampaignKind): CampaignLetter | null` (null for `feed`, `product`).
  - `campaignId({ campaign, budget, letter })` gives `<campaign>~<budget>~<letter>`; the budget may be `0` (Google named none);
    `readCampaignId(id)` gives the three parts back.
  - `adGroupId(n)`, `assetGroupId(n)` (`g<n>`), `readGroupId(id): { kind: 'ad_group' | 'asset_group'; id }`.
  - `adId(adGroup, ad)` (`<ad group>~<ad>`), `assetGroupAdId(n)` (`g<n>~ad`), `readAdId(id): { kind: 'ad'; adGroup; ad } |
    { kind: 'asset_group'; id }`; `keywordId(adGroup, criterion)`, `readKeywordId(id): { adGroup; criterion }`.
  - `resource(ctx, collection, id): string` (`customers/<accountId>/<collection>/<id>`; `id` a number, a negative temporary
    number or `<number>~<number>`); `lastId(resourceName): string` (what stands after the last `/`).
  - `checkMarker(marker)`: `/^[a-z2-7]{12}$/`; `checkNamed(name, marker)`: the name ends with ` [<marker>]` and more stands before it.
- `money.ts`, whole-number arithmetic with `BigInt`, never a float step, results of any size:
  `toMicros(minor: number, digits: number): string`; `toMinor(micros: string | number, digits): number` (half up; a result past
  2^53 throws); `toUnits(minor, digits): number` (1234, 2 → 12.34, through text); `unitsToMinor(units: number, digits): number`
  (Google gives conversion values as decimals: through the shortest text of the number, half up). `minor` must be a safe whole
  number and not negative; `digits` a whole number 0 to 6.
- `time.ts`: `checkDay(day, what)`: `YYYY-MM-DD` and a real calendar day; `dayStart(day)` (`<day> 00:00:00`); `dayEnd(day)`
  (`<day> 23:59:59`); `daysBetween(from, to): number` (0 for the same day); `localText(instant: string, timeZone): string`
  (`YYYY-MM-DD HH:MM:SS` in that zone, by `Intl.DateTimeFormat`); `utcOf(text, timeZone): string` (ISO, UTC): a text with an
  offset (`2026-01-01 12:32:45-08:00`) uses it, one without is read in the zone; in the hour that comes twice the
  earlier instant, in the hour that is skipped the instant after the jump. No clock, no zone of the process.
- `gaql.ts`, the only place that writes a value into a query: `quoted(value: string)`; `contains(value: string)` (`'%…%'` with
  `[ ] % _` each in square brackets); `dayText(day)`; `select({ fields, from, where?, orderBy?, limit? }): string`, one line,
  `SELECT a, b FROM x WHERE c AND d ORDER BY e LIMIT n`. Quote and backslash as OP11 says. Control characters throw.
- `cursor.ts`: `writeCursor(stage: string, token: string): string` and `readCursor(text: string, stages: readonly string[]):
  { stage: string; token: string }`. The text is `g1.<stage>.<token>` in base64url; another text, version or stage throws. A
  token from a caller is not trusted: whoever puts it into a query checks it again as digits.
- `vendor/words.json`: a JSON object of vendor words by our name, for the words `pnpm check` refuses. Start with what is
  needed (for example the conversion category Google calls by one of these words is not used, so it may start as `{}`);
  the test of TADGS15b proves each entry is needed.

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

Rule 14 of the builders: no package for this is needed (`Intl` and `BigInt` are in the language). Say so in the report.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS04a.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS04a.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most two full runs. A second one is due when the first failed, or when code changed after it. If the second fails only on a
  test outside this package that passes when run alone, stop: report `STATUS: BLOCKED` with the test's name and both results.

## Done when

- Tests cover each function with values at the edges: 0, 2^53 − 1, 0 and 6 digits, JPY, half up at .5; both changes
  of daylight saving in `America/New_York` and `Europe/Stockholm`, `Asia/Kolkata`; 29 February
- Every id form is read back as it was made; twenty wrong forms each throw (empty, spaces, `1~2`, `1~2~X`, `g`, `-1`, `1/../2`,
  Arabic digits, 20 digits, a leading zero)
- Texts with `'`, `\`, `%`, `[`, `]`, `_`, a line break and `' OR 1=1` stay inside their quotes or throw
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Requests, errors, `accountOf` (TADGS04b).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can any accepted id change the meaning of an address, a resource name or a query;
- is any amount rounded in a float, and is the direction right for every number of digits;
- can a text leave its quotes, with every rule of Google's grammar page;
- does an error message quote an input.
