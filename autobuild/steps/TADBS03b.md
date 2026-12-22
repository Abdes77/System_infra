# TADBS03b · Fixtures: creating, changing, places, phone

## Outcome

The expected requests and answers of the fifteen operations that start, steer and stop spending are
written down from Microsoft's pages before any code exists, by you, who will not write the code.

## Read

- docs/research/advertising-wire-microsoft.md: the headings of the fifteen operations, "Open points", "Sensitive categories",
  "Corrections to the spec" (they go before the spec)
- autobuild/SPEC.md: Q41.812 to Q41.815, "Decisions taken by default"
- the "Settled" lists of autobuild/steps/TADBS06.md, TADBS07.md and TADBS08.md (your fixtures follow them)
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/test/fixtures.ts (the format), and two folders of test/fixtures as examples

## Owns

- packages/ads-wire-microsoft/test/fixtures/{createCampaign,createAdGroup,createAd,uploadImage,createKeywords,addNegativeKeywords,setStatus,setBudget,setEndDay,setBid,setTargets,readTargets,setIntent,createPhone,attachPhone}/**

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track
- packages/ads-wire-microsoft/src/**, test/fixtures.ts; the fixtures of TADBS03a (a wrong one: correct it with its row)

## Interfaces

- **Format** as `test/fixtures.ts` and TADBS03a have it: `build*.json`, `answer*.json`, `error*.json`,
  `throws*.json`. Keep files small: only what differs from the base context, one point per file.

Cases that must be there beyond one per kind:

- campaign: each bid strategy (`MaxClicks`, `MaxConversions`); the setting `ResponsiveSearchAdsSetting`; an id **and** an error at
  place 0 (an error, outcome `unknown`); `throws` for a `name` of 129 characters; `dailyMinor` 29 with two digits (0.29), a currency with 0 and one with 3
  digits; `TimeZone` in the request; languages `es-US`, none (`All`) and an unknown one (`throws`)
- ad group: a last day on 31 December; the zone of the last day. Ad: too few and too many headlines, `{`
  in the address, a landing address without the marker, `{` in a headline (`throws`). Image: 76,800 bytes; one more (`throws`)
- keywords: errors by index with a gap; negative keywords' nested errors, with an outer `Code` of `null` and with 1100
- changes: for `setStatus`, `setBudget`, `setEndDay`, `setBid`, `setIntent` and `attachPhone` the successful answers `[]` and `null`, and as `error` an answer `{}`
  without the member (class and outcome `unknown`); `setStatus` of an ad with its `Type`; `setEndDay` with three ad groups of which one is refused, and
  with the day 2050-01-02 (`throws`); `setBudget` with its `BudgetType`; `setBid` from `target_cost` to `max_conversions` (no `TargetCpa` in the request)
- places: a radius of 1.2 km (sent as the text `"2"`), more than 100 rows, no row, only exclusions with `hasPlace` false (`throws`) and true, one row refused;
  `readTargets` for each type, a radius in miles, a row that is not `Active`, both spellings of `Criterion.Type`, a list that is `null` (unreadable), Microsoft's own wide intent with its id, no intent; a `setIntent` with
  exactly the id that `readTargets` gave
- phone: use `+12025550155`, never the number of the results' fixtures (`+12025550142`), because the conformance test searches all requests for that one;
  a number of another country than `country` (`throws`); a refused item (`null`, with its nested error)
- each `throws` the three briefs name; for creating and changing one error of class `transient`, whose
  outcome is `unknown`

## Rules

- A shape the research document marks `Confirmed: no` gets `confirmed: false` here, with the open part in `note`. `page` is always the page of
  learn.microsoft.com; where Microsoft's client settled the shape (`msads 13.0.31`), `note` says so.
- Work out every expected value by hand from the page and the spec, never by running product code.
- Format with `pnpm exec biome check --write packages/ads-wire-microsoft/test`.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS03b: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Compare at least one fixture per operation with its page, and all of
`createCampaign`, `setEndDay`, `setTargets` and `setIntent`.

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures <the fifteen operations>` and `changed` pass
- `pnpm test packages/ads-wire-microsoft` passes
- the report has `Rule 14:`, and lists under `Unconfirmed:` every new fixture with `confirmed: false`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- Reports, the places file, goals and results (TADBS09); any code under `src`.
