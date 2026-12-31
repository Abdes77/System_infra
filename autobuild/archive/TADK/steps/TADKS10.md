# TADKS10 · Cost of an item

## Outcome

`src/spend.ts` says the most one item can still cost this month and next month, with everything in
flight counted; `src/item.ts` (`itemAfter`) says what an item looks like after a change, uncertainty
included. This is the figure every later decision rests on.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 217 to 335 (Q41.110 to Q41.113) and 685 to 719
- the marks **[corrected: ...]** there and decisions 23 to 29 of the spec (lines 753 to 782)
- docs/DECISIONS.md, the lines of the steps whose cases judge this one: `grep -n "^- TADKS0[89]" docs/DECISIONS.md`.
  Some answers go beyond the spec's words; those lines say how and why
- docs/design/part-41.md lines 175 to 220 (the spec is stricter; see below)
- packages/ads/src/calendar.ts, src/capabilities.ts, src/guard.ts, test/run/spend.ts

Do not open `test/reference/spend.ts` before your code passes the cases: two readings of the spec are
worth more than one.

## Owns

- packages/ads/test/fixtures/spend/*.json and item/*.json: the five new cases below, added, none changed;
  test/spend-cases.test.ts when it needs it
- packages/ads/src/spend.ts, src/item.ts, src/index.ts, test/spend.test.ts, test/item.test.ts,
  test/exports.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md, "A fixed case that is wrong", allows

## Interfaces

- `itemAfter(item, action, at)` with the signature of Q41.112, exported by `src/index.ts`. It is the only
  writer of `since`: `endDayMoved: true` for a `set_end_day` at Google and nowhere else; a budget change
  writes `since` without the member. `previousMaxMinor` never falls on one day: it is at least the row of
  that day and what `since` already holds for it.
- With `endDayMoved` 5c counts although `p` equals `b`; with `p` 0, or at Microsoft, it changes nothing. An item
  without the member costs what it cost before the member existed.
- `src/spend.ts`, internal: the cost of one item over the ranges `this` and `next`, its settled and open
  parts apart (TADKS11 adds the range `end` and lifetime budgets there; TADKS13 needs `B(d)`), and one
  function `accountRange(input, account, range): bigint | null` that adds the items of an account with
  the changes in flight. It answers null for malformed data (Q41.116): the runner of the two months asks
  those cases here already; the check stands in one internal function that TADKS11 to TADKS13 use too.
  Amounts in thousandths, whole numbers or `BigInt`, rounded up once per item
  and range. Fix the exact names in the file and list them in the report under `Provides:`.
- What starts anew at which change (month: Google at a budget or end-day change, Microsoft at a budget
  change; week: Meta with a limit, TikTok and LinkedIn with none), Meta's 7.25 with an end day, and
  LinkedIn's lost week: private constants, each with its source page and the sentence. The comments in
  `capabilities.ts` are not enough.
- **Stricter than the design**: 5b to 5e (what a changed budget costs, Amazon's day rule only), the
  week that begins before `from`, LinkedIn with an end day, 4a to 4e (a week after a changed budget), a moved end day at Google. The
  spec holds.

## Five cases first

The review of TADKS09 found five faults that no fixed case would show. **Before your code runs on them**, work
each out by hand from the spec, write it with its `why`, and only then compare with the reference
(`pnpm test packages/ads/test/spend-cases.test.ts`). The gate asks for the tags. These are the situations;
the numbers in brackets are the planner's, for you to check after your own:

| Tag, kind | Situation |
| --- | --- |
| `removed-item`, item | A budget change at Google on a `removed` item with no row for the day: nothing is in force, so a row of 0 and `previousMaxMinor` 0 |
| `b-above-rows`, spend | 5b with `b` over every row: Google, paused on 20 January, rows of 500 from the 1st to the 20th, `b` 1,000, `since` null, 1,000 a day read to the 18th, end day 10 February (20,000; 0; to the end 2,000) |
| `bad-since-day`, spend | `since.day` 30 February: no figure |
| `bad-amount-in-flight`, spend | a `set_budget` in flight to 1.5: no figure |
| `create-already-listed`, spend | a create and its start in flight at Google on 16 January, and the item `<accountId>/<planKey>` is listed already, paused, 1,000, end day 10 February: counted once (30,400; 30,400; to the end 50,400) |

## Done when

- the five cases stand: `node autobuild/steps/tadk-checks.mjs cases item TADKS10` and `... cases spend TADKS10`

- `test/spend.test.ts` runs every spend case through the runner for `this` and `next`, and
  `test/item.test.ts` every item case; `node autobuild/steps/tadk-checks.mjs spot item` and
  `... run item` pass
- then, against `test/reference/spend.ts`: at least 3,000 generated items (all platforms, changes in
  flight, late figures, month and week edges, zones with daylight saving) give the same cost
- properties: one more change in flight never lowers the cost; the order of `inFlight`, `days` and
  `spend` does not matter; a higher budget never lowers it **while `since` is null, or `p` is not 0 and
  neither budget equals `p`**; a later `now` without new figures never lowers it **within one local month
  and when `days` gets a row with the budget in force for each day that passed**
- a test shows the jump the spec wants (Q41.111, 5c and 5d): Google, 1,000 a day read to the 18th, `since`
  20 January with `p` 1,000: a budget of 999 costs 33,988, of 1,000 costs 44,000, of 1,001 costs 34,012.
  Do not smooth it; TADKS14 has to live with it. The same jump stands at Meta (4c, 4d)
- the cost with `endDayMoved` is never higher than without it and never lower than 5c; a budget change after
  a moved end day falls back to 5d whenever `p` is 0 or equals the new budget
- tests of their own: `itemAfter` with an end day at Google and at the other five; over midnight into a new
  week; a week that began in the month before `since`'s month and one after it
- `node autobuild/steps/tadk-checks.mjs kept spend item guard watch` and
  `exports TADKS10` pass; the report has the line `Provides: `
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Range `end`, lifetime budgets, conversion, `worstCase` (TADKS11).

**Fable owed**: independent review of the item cost and `itemAfter` (money). The reviewer looks for a day
on which a platform that keeps its published rule could spend more than the function says.
