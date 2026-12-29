# TADKS09 · Fixed cases of what an item can cost

## Outcome

Before any cost is computed by the package, at least 80 cases say what the answer must be, each with
its arithmetic, and a small reference computed straight from the spec agrees with every one. TADKS10
and TADKS11 are judged by them.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 217 to 372 (Q41.110 to Q41.115) and 681 to 720
- the marks **[corrected: ...]** in those lines and decisions 23 to 29 of the spec (lines 749 to 778): rules
  that became stricter after TADKS02; docs/DECISIONS.md, the lines `TADK plan`
- docs/design/part-41.md lines 175 to 220 and 1939 to 1984 (`GuardItem` to `GuardInput`)
- packages/ads/src/capabilities.ts, src/guard.ts, src/change.ts (types, `changeKey`)

## Owns

- packages/ads/test/fixtures/spend/*.json, test/fixtures/item/*.json, test/run/spend.ts,
  test/reference/spend.ts, test/spend-cases.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/src/** (nothing of `src` computes money yet), any other package or tool

## Interfaces

- **Every case says in its `why` whether the item has an end day** (the gate looks for the words): Meta costs
  7.25 × a week with one, LinkedIn loses its week. A Meta case without an end day stands in a connected
  account, because a managed item without one has no worst case.
- New rules that each need cases of their own: Meta's week after a budget change (4c, 4d), TikTok and
  LinkedIn with the day rule only (4e), a `since` in a week that began in the month before, a `since` in a
  later week (4a), two budgets in a week without a `since` (4b), a moved end day at Google and at another
  platform (E8, E9), each of them in flight too. **`since.endDayMoved`** (contract, 22 December 2026): the end
  day moved nearer and later, on the 1st (E10) and inside a month, a budget change after it in the same
  month (E11: the member is gone), the same state without the member (5d, E12 and E8 without it: 46,000),
  and a cut and a moved end day on one day (`previousMaxMinor` keeps the day's highest budget).
- Keep `days` and `spend` as short as each case allows: a reviewer reads them.
- A file is a JSON list of `{ name, why, tags, input, expected }`. `name` is unique over the kind.
  `why` is the arithmetic a person can follow with paper, naming the rule (`Q41.111, 5c`).
- `spend`: `input` is the full `Omit<GuardInput, 'changes' | 'approved'>`; `expected` is what `worstCase`
  returns: per account `{ minor, nextMinor, untilEndMinor }` or `null`. At least 80, at least 5 per
  platform, with every tag of the list `KINDS.spend.tags` in autobuild/steps/tadk-checks.mjs (read
  that list; each tag names a branch of Q41.111 or Q41.113, or an edge of Q41.115).
- `item`: `input` is `{ item, action, at }` and `expected` the item `itemAfter` returns (Q41.112); at least
  15, with every tag of `KINDS.item.tags`.
- `test/run/spend.ts` exports runners that take the function as an argument: one that compares
  `minor` and `nextMinor` only (for TADKS10, which has no end range yet: cases tagged `no-end-managed`
  are compared in TADKS11), one for the whole `worstCase`, one for `itemAfter`.
- `test/reference/spend.ts`: the item cost and `itemAfter` written plainly from the text, day by day, in
  `BigInt`, slow and simple. It imports nothing of `src` but types and `CAPABILITIES` and has its own
  few lines of calendar. `test/spend-cases.test.ts` runs every case against it. Work the numbers of
  each case out by hand first; where hand and reference differ, find out which misread the spec.

**Settled by the plan** (write it as a decision line). The table of Q41.115 names a last settled day
that Meta and LinkedIn cannot have reached: they settle after 48 hours (`settleHours`), so on the 13th
the 11th is still open, and a reading later than `now` counts as `now`. With `now` on the day the table
names, LinkedIn's E2 is 52,000, not 51,000 (E5 49,800, E6 23,000, E7 36,500; Meta's E6 22,250). The rule
holds, not the shortcut: in the cases E1 to E12 `now` is noon of the day named for Google and
Microsoft, and **noon of the next day** for Meta and LinkedIn, the change itself staying on the day
named; then every number of the table is right (the planner worked all of them out again after TADKS02).
In Meta's E4 that makes 9 January an open day of an earlier week: 1,750, not 0 (4a). Add for LinkedIn's
E2 and Meta's E6 a case with `now` on the day named and the higher number.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases spend` and `... cases item` pass
- `pnpm test packages/ads/test/spend-cases.test.ts` passes: the reference agrees with every case
- every case E1 to E12 exists for the platforms of its table, with the table's numbers
- the report has the line `By hand: ` naming at least 30 cases whose numbers were worked out without the
  reference, and `Found: ` with every misreading the comparison brought to light, or `none`
- `node autobuild/steps/tadk-checks.mjs exports TADKS09`, `pnpm test packages/ads/`, typecheck, lint and
  check pass; the report lines of TADK-common.md

## Out of scope

- `src/spend.ts` (TADKS10); the guard's and the watchdog's cases (TADKS09B).

**Fable owed**: independent review of the cost cases. The reviewer works out at least 20 cases by hand,
two per platform and one per branch of Q41.111 (5) and Q41.113, before looking at `expected`.
