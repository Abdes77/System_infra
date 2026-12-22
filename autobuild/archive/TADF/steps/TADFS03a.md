# TADFS03a · Vendor tables and the run over fixtures

## Outcome

The tables of Meta's numbers exist with page and day, and so does the test run that measures KAD14. A wrong
zone or currency can never be corrected at Meta once an account exists.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 705 706 710 718 Tables`
- packages/ads-wire-meta/src/{constants,registry}.ts; `sed -n 1,10p packages/config/src/design/registry.ts`; `sed -n 212,275p packages/money/src/currencies.ts`
- Meta's pages of the tables, named in the research

## Owns

- src/vendor/{timezones,currencies,locales}.json, src/tables.ts
- test/conformance.test.ts, test/conformance/{run,context}.ts, test/conformance/open.json, test/{tables,runner}.test.ts (paths inside packages/ads-wire-meta, here and in all later briefs)

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

- Each table: `{ "page", "read", "note", ... }`. `timezones.entries`: IANA name to `{ "id", "country" }`; on
  Meta's page the number follows the name; `note` lists what is left out (common file 2.16). `currencies`:
  `whole` and `hundredths` (Meta's lists) and `digits` (minor digits where they are not 2, equal to
  `DIGITS_NOT_TWO` of `packages/money/src/currencies.ts`). `locales.entries`: language (BCP 47, lower case) to
  Meta's numbers, **only numbers that stand on a page of Meta**; the list may be short, and the note says so.
- `src/tables.ts`: `zoneOf(iana): { id: string; country: string } | null`, `currencyUnit(code): 'whole' |
  'hundredths' | null`, `digitsOf(code): number | null`, `localesOf(tag): number[] | null` (`en-US` falls back to
  `en`).
- Numbers stand on a page only for `en-us` 6, `en-gb` 24 (so `en` is both), `de` 5 and `fr` 9 with 44. Leave out 51 (a joke
  language) and the currency `FBZ`.
- 433 of the 480 zones are places. Where a place has an old and a new name with a number each (Calcutta 476, Kolkata
  71), each name keeps its own; a place with only one name at Meta gives its number to both names. Nine old names are
  not in this machine's `zone.tab` and are mapped by hand: Kiev, Godthab, Indianapolis, Uzhgorod, Zaporozhye, Enderbury,
  Calcutta, Katmandu, Buenos_Aires. Meta has no `America/Ciudad_Juarez` and no `America/Coyhaique`: null.
- The runner as in the common file's section 3. `run.ts` holds pure functions that take operations, files and
  `open.json`, so `runner.test.ts` proves them on a small invented wire. It knows the 31 names; compares the
  address by host and path exactly and by decoded query parts in any order; demands the proof's placeholder plainly
  in the raw address; compares `headers` (names in lower case, all of them, values exactly), `body` as JSON with bare
  whole numbers beyond `Number.MAX_SAFE_INTEGER` read as `{ "$int": "<digits>" }`, `secrets` in any order, `effect` (Q41.704), and what `parse`
  returns. At the end of this step both lists of `open.json` hold all 31 names.

## Tags

- `tables-zones:` New York 7, Chicago 6, Los Angeles 1, London 58; every name is valid for `Intl.DateTimeFormat`; no number twice except for old and new names of one place; at least 400 entries
- `tables-currencies:` the eleven currencies of the spec are `whole`; USD, EUR, GBP and JOD `hundredths`; an unknown code gives null
- `tables-digits:` equal to the table of `packages/money`, imported by relative path in the test only
- `tables-locales:` `en-US` 6, `en-GB` 24, `en` both, `de` and `de-AT` 5, `fr` 9 and 44; Spanish and every other language null
- `runner:` on the invented wire: a wrong path, query part, encoded placeholder, header, body, long bare number sent as text, secret, value or error fails; a missing kind, page or day fails; built but listed open, or open but not listed, fails; the KAD14 line is right at 0, part and 31

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s03a` passes, and the conformance run prints `KAD14 meta: 0 of 31 operations complete (0 %)`
- the report has the line `Verify: exit 0` and the lines `Rule 14:` and `Copied files:`

## Out of scope

- The fixtures (TADFS03b to 03d).

## For the reviewer

- Compare forty zones, all `whole` currencies and every language number with the saved page text in `.tmp/meta-pages/` (fetch it if missing).
- Break the runner's input in ways its tests do not try: it judges every later step.
