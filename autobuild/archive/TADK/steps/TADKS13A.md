# TADKS13A · The total by calendar month

## Outcome

While a tenant's accounts stand in two months, the guard compares each month's total with the limit by itself
and holds back every raise it cannot answer for. The watchdog has no gap at the turn of a month, and a first day
of spending that was never read is no longer counted nowhere.

## Why

The review of TADKS13 found that `monthTotal` adds each account's *own* present month. Between the first and the
last midnight at a month end these are two months, so a January could end over the total (its report,
autobuild/reports/TADKS13.review.md, findings 1 and 2). The rule is decided: no contract change, no new reason.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 359 to 376 (Q41.114, the part "The total is a sum by calendar month"), 443 to 487 (Q41.118, Q41.119), 514 to 558
  (Q41.123)
- docs/DECISIONS.md: `grep -n "^- TADKS13\|^- TADK plan (after TADKS13" docs/DECISIONS.md`
- docs/design/part-41.md lines 158 to 173 (4.1)
- packages/ads/src/funds.ts, src/guard.ts, src/watch.ts; test/guard-inputs.ts, test/watch-inputs.ts,
  test/guard-limits.test.ts

## Owns

- packages/ads/src/funds.ts, src/guard.ts, src/watch.ts; src/spend.ts only for "Speed" below (`Mended:`)
- packages/ads/test/fixtures/guard/months.json and test/fixtures/watch/months.json (new); test/fixtures/watch/state.json
  only for the two corrected cases below
- packages/ads/test/reference/total.ts, test/months.test.ts (new); test/watch.test.ts and other test files only where
  they must follow a changed internal signature; docs/DECISIONS.md (new lines, see TADK-common.md)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- any exported shape or function signature; packages/ads/test/fixtures/**/*.json except as named above

## Order of work

1. The fixed cases, by hand from the spec, each with its `why`. 2. The reference `test/reference/total.ts`: the totals
of an input for each calendar month, written from Q41.114 alone, importing nothing from `src/funds.ts`,
`src/guard.ts` or `src/watch.ts` (it may take each account's own figures from `worstCase`). 3. The code. 4. The
properties.

## The fixed cases

Google, EUR, total 100,000 unless said; accounts connected, budgets 100, end day 10 February, figures read at `now`.
**Amsterdam** spent 93,000 in January: 89,900 on the 1st by a campaign that is not listed, 100 a day by `a`. In February its
`from` is 30 January, with 92,800 in `spentBeforeMinor`. **New York** spent 5,000 to 30 January: 2,000 on the 1st by
one that is not listed, 100 a day by `n`. The numbers are the planner's; work yours out first, then compare.

| Tag (guard) | Situation | Planner's answer |
| --- | --- | --- |
| `two-months-same-hour-before` | 31 January 22:30 UTC, `n` to 2,500: both in January | refused, `total_cap`; 93,000 + 7,800 = 100,800; next month 3,040 + 76,000 |
| `two-months-older` | the same raise at 23:30 UTC (the review's example) | refused, `total_cap`; `worstCase` null |
| `two-months-later` | 23:30 UTC, `a` to 200 | allowed; February 4,000 + 3,040 = 7,040; the month after 6,080 + 3,040 = 9,120 |
| `two-months-over` | the same with a total of 7,039, and with 7,040 | refused, `total_cap` and `next_total_cap`; with 7,040 `next_total_cap` alone |
| `two-months-lowering` | 23:30 UTC, `n` paused, also with basis `safety` | allowed; `worstCase` null |
| `two-months-costless-now` | a paused campaign in New York without a row for today: its budget raised, then started | the budget allowed, the start refused with `total_cap` |
| `two-months-never-spent` | Amsterdam is new: nothing before, no rows | the raise in New York allowed; 7,800; 76,000 |
| `two-months-closed` | a closed managed account in `Pacific/Kiritimati`, no items, 1 in `spentBeforeMinor`; New York raises on 31 January 12:00 UTC and on 1 February 05:00 UTC | refused with `total_cap`; then allowed |
| `two-months-no-limit` | `total.limitMinor` null | `no_limit` alone |
| `two-months-three-zones` | Tokyo, Amsterdam and New York at 23:30 UTC, a raise in each | your own |
| `two-months-far` | Kiritimati and Pago Pago on 31 January 10:30 UTC (there still the 30th) | your own |

Also a case at the end of February and one of a year's end; one with two currencies; one where an account in the
older month has no rate (`no_rate` as before).

| Tag (watch) | Situation | Planner's answer |
| --- | --- | --- |
| `two-months-far` | 31 January 09:20 UTC. Kiritimati: 36,000 known in January, nothing runs. Pago Pago, 1,000 a day: 22,000 known, 2,000 of it on the 30th, today there. Total 59,999, and 60,000 | the 31st in Pago Pago counts: 58,000 + 2,000. `pause`, `total` for Pago Pago; with 60,000 `near`. At 09:10 `near` for both (Kiritimati's midnight, 10:00, is not touched) |
| `two-months-near` | Amsterdam and New York around 23:00 UTC, a total that just holds | the same answers as today's code: nothing changes for zones up to 24 hours apart |
| `never-read-first-day` | `figuresReadAt` null, 1,000 a day since yesterday, limit 3,999, and 4,000 | 2 x 2,000 = 4,000 could come: `pause`, `limit`; then `near` |

Two cases of `watch/state.json` follow the old reading and are corrected: "Figures never read, running since yesterday"
(could come 4,000, not 2,000) and "Figures never read, running for two days" (6,000). Each with its line `Fixture
corrected: watch/<name>: ...`. No other existing case may change.

## Interfaces

- The figures of an account are untouched; only which of them are added for whom changes. Work the months of the
  accounts out **once** per call of `guardChanges`, not per change.
- "Can cost anything in it": the item of the change, with the change counted (the higher of all looks), has an open part
  over 0 in the range `this`, or no figure. A create stays as it is: it raises nothing by itself.
- `total_cap` stands once, also when the hold and another total meet.
- Accounts whose zone or fields cannot be read have no month; they refuse every raise already (`unknown_budget`).
- `watchSpend`: no hold and no new cause. Only the total gets the days to the end of the month, only for accounts more
  than 24 hours apart, and only for the account that is still in the earlier month, never for the one that has left it
  (that mistake counts a whole new month and pauses a healthy tenant; the planner made it).
- The comment on `guardChanges` and on `total_cap` says what a held raise looks like (`total_cap`, `worstCase` null) and when
  it ends.
- **Speed.** Target unchanged: 5 ms (Q41.132), now also at a month end. In the planner's trial the new sums cost about
  0.3 ms and brought the median to 4.8. An easy 15 to 20 %: `isSoundAccount` in `src/spend.ts` builds one
  text per row to see that rows are unique; rows that rise by day within each item are unique without that. Rows in
  another order go the old way. More is TADKS13B's.
- An answer of Q41.121: the order of accounts does not matter, at a month end too.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases guard TADKS13A`, `... cases watch TADKS13A`, `... run spend item guard watch`,
  `... spot spend guard watch turns` and `... kept spend item guard watch` pass; the last names two corrected cases
- `... exports TADKS13A`, `... signatures guardChanges watchSpend worstCase` and `... speed 5` pass
- on at least 2,000 generated inputs at month ends (January, February, April, December; two to four accounts in at least
  three zones, among them Amsterdam with New York and Kiritimati with Pago Pago; both sides of each midnight),
  `guardChanges` agrees with the reference on both totals and on `total_cap` and `next_total_cap`; with all accounts in
  one month every answer equals that of the sums before this step
- **the month really holds**: at least 300 stories of a few days over a month end, two or three zones, raises, cuts and
  moved end days tried at any hour, against LinkedIn with end days (only the day rule holds there, so a greedy
  platform spends exactly 2 x the day's highest budget): no calendar month's sum over the total. The same stories with
  the old sum pass it (the planner: 62 of 600): the test shows both. Try changes mostly in the 36 hours around the
  turn: a story with 40 tries costs about 10 ms
- the watchdog on at least 200 short stories with Kiritimati and Pago Pago, from the day before the first midnight:
  0 over the total, and more than 0 without the new days (the planner: 10 of 600); with zones up to 24 hours apart every verdict is the one of the code before
- pauses and everything that is not raising are allowed at every generated month end
- the report has the lines `Plan changes needed: ` (or `none`), `Speed: ` and `Held: ` (how often raises were held in the stories)
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Any member of `GuardInput`; the functions of TADKS14; making the tests faster (TADKS13B).

**Fable owed**: independent review of the totals (money): can any month of any set of zones still end over the total
by a change the guard allowed, and can the watchdog miss one? Three results at a month end by hand.
