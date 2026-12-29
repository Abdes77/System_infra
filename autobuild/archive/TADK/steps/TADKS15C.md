# TADKS15C · A change on its way

## Outcome

A change may reach the platform up to 60 minutes after the guard judged it, and no answer of the kernel is too low because of it: not the
worst case, the verdict, the budgets, the funded day nor the watchdog. The simulator proves it from the instant of sending, for all six platforms.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 225 to 247 (Q41.110), 302 to 352 (Q41.112, Q41.113), 483 to 525 (Q41.119, Q41.120), 538 to 625 (Q41.123 to Q41.125),
  875 to 893 (decision 30, its last point)
- autobuild/reports/TADKS15B.review.md, "Found and not changed", 1; docs/DECISIONS.md: `grep -n "^- TADK plan (after TADKS15B" docs/DECISIONS.md`
- packages/ads/src/spend.ts (`worksBy`, `early`), src/guard.ts (`withApplied`, `raises`), src/budget.ts (`partsOf`, `withBudget`, `endingOn`,
  `costUntil`), src/watch.ts (`touchedDays`); test/story-raise.ts, test/raise.test.ts, test/month-inputs.ts, test/run/guard.ts, test/reference/spend.ts

## Owns

- packages/ads/src/spend.ts, src/guard.ts, src/budget.ts, src/watch.ts
- packages/ads/test/fixtures/{spend,guard,watch}/on-the-way.json (new); the six old cases named below, in their own files
- packages/ads/test/late.test.ts, test/story-raise.ts (stories from the sending), test/run/guard.ts (`withChange`), test/reference/spend.ts, test/month-inputs.ts, test/budget-inputs.ts,
  months.test.ts, months-stories.test.ts, and numbers by hand in other test files where they are the old rule; docs/DECISIONS.md (new lines, see TADK-common.md)

## Do not change

- packages/ads/src/simulate/**, test/simulate/** (the opponent stays), src/model.ts, capabilities.ts, change.ts, index.ts, item.ts,
  packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- any exported shape or signature; the 60 minutes are one named constant in `src/spend.ts`, not exported from the package

## The rules (decided)

`way` = 60 minutes, `effect` = the platform's `effectMinutes` (30 or 60). Both together are at most two hours, so at most one midnight lies between.

1. **In flight** (Q41.113): `w` = local day of `now` + `way` + `effect`. `early` and every other term stay as written. They are right for a change
   that works on either day: today counts `f x B(today)` in full, the first day of a new period counts `early` in full, and after it the
   whole period or the rest from `w` on counts, whichever is more. State A needs nothing: status and end day hold on every day.
2. **Judged** (Q41.119, Q41.120): the guard judges at the very instant of sending, with `itemAfter`, not with state B, so rule 1 alone does not help
   it. An allowed or judged change counts as the item before it, as `itemAfter(..., { sentAt: now, confirmedAt: now })` **and** as the same with
   `confirmedAt: now + way`; the highest per range. Also in the test whether a change is raising. **Never the later look alone**: it is sometimes
   lower than the present one (Microsoft, 5d by an equal `p`: 33,884 for 37,887).
3. **Budgets and funds** (Q41.124, Q41.125): `largestBudget`, with `endDay` too, must hold for both looks; `fundedUntil` at Google takes the highest of all looks
   of the moved end day (with a start in flight there are four, not two). `largestDaily` and `largestMovableDaily` keep every number.
4. **Watchdog** (Q41.123): a pause is a change too. The touched days go to `now + i + way + effect`.

Nothing may become lower than before the step, in any range, and no verdict milder.

## The cases, before the code

By hand from the text first, each with its `why`. Zone UTC, `b` 1,000, end day 10 February, active since 1 January, nothing read, unless said. "Read" is 2,000 a
day to the day named. The planner's answers, for you to check after your own; each has a twin one minute earlier that keeps the old number (in brackets):

| Case | Range | Answer |
| --- | --- | --- |
| In flight, Google: to 2,000 on 31 January 22:30 | February; to the end | 2 x 2,000 + 60,800 = 64,800 (60,800); 50,000 (46,000) |
| In flight, Google: end day to 8 February, 31 January 22:30 | February | 2,000 + 30,400 = 32,400 (30,400) |
| In flight, Microsoft: to 2,000 on 31 January 22:00 | February | 4,000 + 56,000 = 60,000 (56,000) |
| In flight, Microsoft: cut to 500 on 31 January 22:00 | February | 2 x 1,000 + 28,000 = 30,000 (28,000) |
| In flight, Amazon: to 2,000 on 31 January 22:00 | February | 28 x 4,000 + 4,000 = 116,000 (56,000) |
| In flight, Meta: to 2,000 on Saturday 16 January 22:30, since the 10th | January | 3,500 + 3,500 + 3,500 + 14,500 + 14,500 + 3,500 = 43,000 (39,500) |
| Judged, Google: to 5,000 on 5 January 22:30, read to the 3rd | January | 8,000 + 10,000 + 10,000 + 26 x 5,000 = 158,000 (153,000) |
| Judged, Google: to 2,000 on 31 January 22:30 | February | `p` 3,400: 6,800 + 56,000 = 62,800 (60,800) |
| Judged, Google: cut to 950 on 10 January 22:30, read to the 8th | January | `p` 1,475: 16,000 + 2,000 + 2,000 + 2,950 + 19,950 = 42,900 (40,900) |
| Judged, Microsoft; Amazon: to 2,000 on 31 January 22:00 | February | 60,000 (56,000); 112,000 (56,000) |
| Judged, Meta: the case above | January | 7,000 + 3,500 + 14,500 + 14,500 + 3,500 = 43,000 (39,500) |
| Judged, TikTok: to 2,000 on Saturday 23 January 22:00, since the 17th | January | 5,000 + 7 x 2,500 + 2,500 = 25,000 (21,500) |

At least 12 cases for `spend`, 14 for `guard` (among them two verdicts that turn from `allowed` to `refused` by the minute, a cut that becomes raising, a second change
in one list) and 6 for `watch`; `cases <kind> TADKS15C` checks them.

**Old cases that hold the old rule**, in the planner's trial 6 and no other (no item case, no guard case):

| Case | Now |
| --- | --- |
| spend: `Google: a raise in flight that works before midnight` (31 January 23:29) | February 45,600 + 2 x 1,500 = 48,600; to the end 5,000 + 3,000 + 30,000 = 38,000; January stays |
| watch: `Google at 22:50` | 22:50 + 15 + 60 + 30 = 00:35: could come 1,100 + 2,000 = 3,100; `near` stays |
| watch: `Amazon: within the base interval it could pass` | 22:30 + 15 + 60 + 60 = 00:45, a fourth day: 15,200; 62,200 over 60,000: `pause`, `limit` (was `near`) |
| watch: `Kiritimati leaves January, one over`; `..., it fits exactly` | Pago Pago's own 31st is touched: could come 0 becomes 2,000; verdicts stay |
| watch: `Ten minutes before Kiritimati is looked at with February` | 09:10 + 105 minutes is past 10:00 UTC: 60,000 over 59,999: Pago Pago `pause`, `total` (was `near`) |

Correct only these, input and name as they are, each with its line `Fixture corrected: <kind>/<case name>: <arithmetic, Q41.113 or Q41.123>`; amounts and strictness only
go up. What two of them showed is lost with that, so new cases show it again at an earlier hour: `near` only because of the base interval, and
the last look before the midnight of Kiritimati is reached. Should another case change, find out why first.
Lines for `src` too: `Mended: packages/ads/src/spend.ts: ...`, the same for `guard.ts`, `budget.ts`, `watch.ts`; `Reference corrected: Q41.113: ...`.

Test files that hold the old rule in the trial: `spend.test.ts`, "a change that may work after the midnight of the first" (its 33,000 at 23:15 is 34,000 now; 33,000 at 22:15);
`watch.test.ts`, "a day that comes twice" (the edge 01:45 UTC is 00:45); `month-inputs.ts` (`costsWith` counts both looks). The comparisons of
`months.test.ts` and `months-stories.test.ts` with the watchdog of before TADKS13A see nothing any more, because the 60 minutes cover clocks 25 hours apart: compare there with
that watchdog **with 0 minutes on the way**; every case, seed, count and assertion stays. `test/run/guard.ts` counts both looks as the text says.

## Look at this too (the reviewer as well)

- `fundedUntil` for `D` = today on the platforms other than Google sets the end day in the item without `itemAfter`, so a move that arrives after midnight is not counted for
  tomorrow. Using `itemAfter` there changed `funded-until.test.ts`, "takes the earliest today of several accounts" (2027-01-16 becomes null). Decided: it stays; nobody is told a
  later day by it, and the move itself is judged by the guard. One decision line if you find a story in which money is lost by it.
- A budget lowered while paused and started on the same day stays the caller's (decision 30). The stories leave it out, as in TADKS15B, and nothing else.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases spend|guard|watch TADKS15C`, `... run spend item guard watch`, `... kept spend item guard watch`, `... mended TADKS15C`,
  `... spot spend item guard watch budget turns` (all numbers as they stand: none changes by this step), `... signatures guardChanges worstCase largestDaily fundedUntil
  watchSpend`, `... exports all`, `... hardlimit` and `... speed 4` pass
- **the simulator from the instant of sending** (`late.test.ts`), at least 1,000 generated stories for each of the six platforms in several tests, each with its own
  seed; by hand at least 5,000 per platform with other seeds. The stories of `story-raise.ts`, but every change reaches the platform 0 to 60 minutes after its verdict (60, 59, 45 and 30 often) and is
  confirmed then or up to 40 minutes later; at least half of the changes are sent in the 150 minutes before the end of a week or month. The figures of each look are taken before the platform has the change.
  - *In flight*: at the sending, half-way and just before it arrives, with the item as it is, the `days` of `itemAfter(item, action, { sentAt, confirmedAt: now })` and the change in `inFlight`:
    this month and the next are never over `minor` and `nextMinor`: **0 above**
  - *Judged*: at the sending `guardChanges` with that one change and limits that never refuse: the platform never spends over `accountMinor`, `accountNextMinor` and
    `fundsNeededMinor` of its verdict: **0 above**
  - *Two changes* at once or up to 20 minutes apart, in one list or the second with the first in flight, arriving in any order: 0 above both
- the test can see, asserted with seeds where it does: without rule 1 stories above in flight at Google, Meta, Microsoft and Amazon; without rule 2 judged stories above at all six.
  The planner's trial, of 5,000 stories each, old `src`: in flight Google 109, Meta 28, Microsoft 85, TikTok 0, LinkedIn 0, Amazon 120; judged 220, 53, 105, 41, 23, 115; with
  rule 1 alone the judged ones stay as they are; with all rules 0 of 30,000 per platform. (The two platforms with 0 have the day rule alone in flight.)
- **nothing lower**: by hand against the `src` of HEAD, at least 10,000 generated inputs each, also moved to the last two hours of a day: `worstCase` in three figures, every
  figure of a verdict of one change, `fundedUntil` and `largestBudget` never higher, `watchSpend` never milder and its amount for the same interval never lower: 0 (report line `Never lower: `)
- **they agree**: a start with `largestDaily` at noon is allowed and one more refused, as before; `largestBudget` against trying every value on at least 200 more small states
  in the last two hours of a day, with and without `endDay` (`everyBudget` then takes both looks of the budget; the trial: 0 of 1,500 wrong); what `fundedUntil` gives at 22:45 the guard does not refuse for `funds`. `budget-search`, `funded-until`, `guard-limits`, `later`,
  `raise`, `resent` pass with every case, seed and count as it was
- `... time 23` (aim at 21: TADKS16 has 24), `pnpm test packages/ads/`, typecheck, lint and check pass; the report has the lines of TADK-common.md and `Never lower: `,
  `On the way: ` (stories, looks and above per platform, new and old rule) and `Plan changes needed: ` (or `none`)

## Out of scope

- The simulator, `itemAfter`, histories (TADKS16), the watchdog's own proof (TADKS16B). A new member or parameter of any exported shape.

**Fable owed**: independent review of the four rules (money): can a change that arrives at any minute up to 60 after its verdict cost more than was judged, at any week or
month end, is anything lower than before, and does the test see both the old `w` and the old look of the guard?
