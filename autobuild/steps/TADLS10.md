# TADLS10 · Figures

## Outcome

The wire reads what each account, campaign, ad group and ad cost and brought, day by day. These figures feed
the spending guard, so they are never silently short and a cost is never rounded down.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1015 (lines 225 to 234), "Decisions taken by default" 12
- docs/research/advertising-wire-linkedin.md: `readFigures`, `## Settled questions`
- packages/ads-wire-linkedin/src: the helpers; `wire.ts` lines 238 to 254

## Owns

- packages/ads-wire-linkedin/src/figures.ts; additions to `adapter.ts`, `notes.ts`
- packages/ads-wire-linkedin/test/fixtures/readFigures/, test/figures.test.ts; docs/DECISIONS.md (a `- TADLS10:` line)

## Do not change

- `src/wire.ts` (the contract; a mistake in it is a BLOCKED report), files of earlier steps beyond adding
  lines or a small additive change you name in the report, and everything outside contract section 2.
- `test/conformance.test.ts`, `test/fixtures.ts` and `test/operations.ts`: the harness that judges this step.

## Interfaces

Fixtures first for `readFigures` (contract, section 5): one request per level, an answer, an error.

Review: open the vendor page named in each fixture and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

- `GET /rest/adAnalytics?q=analytics`, `timeGranularity=DAILY`, `accounts=List(<encoded account URN>)`, `pivot`
  `ACCOUNT`, `CAMPAIGN_GROUP`, `CAMPAIGN` or `CREATIVE` for the levels `account`, `campaign`, `ad_group`, `ad`,
  `dateRange=(start:(year:…,month:…,day:…),end:(…))`, `fields` with plain commas: `dateRange`, `pivotValues`,
  `costInLocalCurrency`, `impressions`, `clicks`, `oneClickLeads`, `conversionValueInLocalCurrency`.
  `maxResponseBytes` 8,388,608. Level `keyword` throws.
- No pages: an answer's `paging` (its `count` is 10 in LinkedIn's sample) means nothing and is not read. The wire cuts
  by time, 31 days for `account`, 7 for `campaign` and `ad_group`, 1 for `ad`. The cursor is the first day of the next
  window (`YYYY-MM-DD`); null is `from`. A cursor outside `from` to `to`, or `from` after `to`, throws. `nextCursor`
  is computed from the input, also when the answer has no rows, and is null after `to`.
- 15,000 rows or more: class `unknown`, code `truncated`. A row whose day is not a single day, lies outside the
  window, or whose pivot is not a URN of the level makes the answer class `unknown`, code `unreadable`; so does a
  row with a cost that is no decimal text or number.
- Costs are read as decimal text and rounded **up** to a minor unit (`minorUp`); a JSON number with a
  fraction arrives as its source text from `readJson` (contract, section 4). A value of conversions is
  rounded down, so a result is never overstated: write that as a `- TADLS10:` line in `docs/DECISIONS.md`.
  A metric that is missing is 0, except `costInLocalCurrency`, which must be there. Negative counts are refused.
- `leads` is `oneClickLeads`; `spendMinor` the cost; the day is UTC. `WIRE_NOTES.readFigures` says that an empty
  answer can also mean that the member may not read the account, that days without activity may have no row, and that
  LinkedIn keeps daily figures for 6 months.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures readFigures` and `notes readFigures` pass
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts figures.test.ts` passes; the tests walk the cursor over
  a year at every level and find each day exactly once, over a leap day and a year's end, and hold 14,999 and
  15,000 rows, zero-decimal and three-decimal currencies
- `node autobuild/steps/tadl-checks.mjs scope` and `contract` pass; the report has `Fixtures first:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS10` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Reports with submit and poll (LinkedIn has none); figures per keyword.
