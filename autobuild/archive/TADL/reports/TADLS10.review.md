# TADLS10 · Figures: review

One small problem found and repaired. No way was found in which `readFigures` misses a day, returns fewer rows than it got, or reads a cost lower than it is.

Changed after the full run:

- `packages/ads-wire-linkedin/src/figures.ts` (the function `plain`)
- `packages/ads-wire-linkedin/test/figures.test.ts` (seven rows added)
- `docs/DECISIONS.md` (one line added)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed. No frozen contract file changed in the step, and no file was copied from elsewhere.

Pages opened: (22 December 2026, all with `?view=li-lms-2026-11`)

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11

## Found and repaired

1. **Low: an amount with more than 30 digits made the whole answer unreadable.** `amounts.ts` refuses more than 30 digits (brief of TADLS04), and `readFigures` passed that on. The page types the
   amounts as BigDecimal and gives no limit of places; one row with a long fraction, or a `0E-40`, would have made every figure of its window unreadable, again on each try. The brief wants a cost
   that is decimal text to be read. `plain` now cuts the fraction after ten places (the most a currency can have here) and puts a 1 for what was cut, unless that was only zeros: the cost
   is still rounded up, the value of conversions still down. The helper and its limit elsewhere are unchanged. The seven new rows fail against the old code and pass with the new. No page shows such an amount.

## What was checked

- **Fixtures against the pages.** `GET /rest/adAnalytics`, `q=analytics`, the four pivots, `DAILY`, `accounts=List(…)` with the encoded URN, the `dateRange` record, `fields` with plain commas and
  the seven field names agree. Both ends of the range are inclusive and in UTC. The rows have the form of the samples (amounts as text, counts as numbers). `USER_NOT_AUTHORIZED` 403 and `DATE_TOO_EARLY` 400 are listed.
  The pages name no status for success; 200 is the contract's rule for a read. What no page shows is `confirmed: false`.
- **Fixtures first.** The ten sums in the step report match the files.
- **Windows.** 31, 7, 7 and 1 days; the cursor comes from the input alone and is null after `to`; bad cursors, days and levels throw. The walk over more than a year reads the days back from the addresses.
- **Never short.** 15,000 rows are `truncated` before any row is read; one bad row fails the answer; a cut body and every status but 200 are errors. About 300 bytes a row leave 15,000 rows below 8,388,608 bytes.
- **Amounts.** Before the repair, 20,000 random amounts with exponents were compared with exact whole-number arithmetic in a throwaway test: all equal, always rounded up. The file was removed.
- **Deviations of the builder.** Refusing two rows for one object and day, and an account row of another account, is right: either would lose or misplace a cost. `minorExact` and `minorUp` behave as before.
- **`accountOf`** reads the right account from the request at every level.

## Not changed, for later steps

- The page keeps performance data for ten years and names the "6-month daily retention period" only for `timeGranularity=ALL`. The note says 6 months, as the brief asks. What `DAILY` gives for an older
  day is not shown: an error, or an empty answer. The server should not take an empty answer for an old day as a cost of 0.
- The page's samples for demographic pivots have a `next` link in `paging`, although the page says that pagination is not supported. The brief says that `paging` is not read. The first live check should compare an
  account with more than ten rows in a window with Campaign Manager.
- A negative amount, such as a correction by LinkedIn, makes the answer unreadable. That is the safe side, and no page shows one.

## Commands run after the changes

- `tadl-checks.mjs fixtures readFigures`, `notes readFigures`, `scope`, `contract`: each ok
- `tadl-checks.mjs tests conformance.test.ts figures.test.ts amounts.test.ts`: `1166 tests passed`, `tadl tests ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
