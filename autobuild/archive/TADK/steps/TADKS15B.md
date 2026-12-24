# TADKS15B · The day of a raise

## Outcome

The worst case is never below what the platform can spend after a raise that works late, and a budget or an end day sent once more
never makes it lower. The kernel gets stricter in three places; the simulator stays as it is and proves it for all six platforms.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 249 to 352 (Q41.111 to Q41.113) and 875 to 893 (decision 30: the rules, with the arithmetic); 390 to 411 (E1 to E12)
- autobuild/reports/TADKS15.review.md, "Found and not changed"; docs/DECISIONS.md: `grep -n "^- TADK plan (after TADKS15" docs/DECISIONS.md`
- packages/ads/src/item.ts; src/spend.ts from `leftFrom` to `bound`; src/budget.ts from `partsOf` to `largestBudget`;
  test/reference/spend.ts; src/simulate/spender.ts, `RULES` in src/simulate/world.ts; test/spend-items.ts

## Owns

- packages/ads/src/spend.ts, src/item.ts, src/budget.ts (`partsOf` and comments)
- packages/ads/test/fixtures/spend/raises.json, test/fixtures/item/resent.json (new); the 25 old cases named below, in their own files
- packages/ads/test/raise.test.ts, test/resent.test.ts (new); test/reference/spend.ts; numbers worked out by hand in other test files
  where they are the old rule; docs/DECISIONS.md (new lines, see TADK-common.md)

## Do not change

- packages/ads/src/simulate/**, test/simulate/** (the opponent stays), src/model.ts, capabilities.ts, change.ts, index.ts,
  test/fixtures/watch/**, packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- any exported shape or signature

## The rules (decided)

`f`, `b`, `p`, `c`, `left`, `week`, `K` as in Q41.111; `S` = 1,000 x what was read on settled days from `c` on.

1. **The day of a change counts by the higher budget** (Q41.111, 4c, 4d, 5c, 5d; `afterChange`). From `c` on at most
   - `anew = f x max(p, b) + 1,000 x left(c) x b` (Meta: `+ (1,000 x week(c) + 250) x b`), less `S`;
   - where 4d or 5d holds (`p` 0, or `p` = `b` without the member): `max(anew, f x p + whole x b)` less `S`, `whole` as today.

   Q41.113 stays: state B counts the day by `B(today)`, at least `b*`. TikTok, LinkedIn and Amazon have the day rule alone, and
   the row of the day holds the higher budget already.
2. **A change that changes nothing** (Q41.112; `itemAfter`): `set_budget` to the budget the item has, on every platform; `set_end_day` to
   the end day it has, at Google. `since = { day: c, previousMaxMinor: H + ceil((A x H - R x b) / f) }`, for the end day with
   `endDayMoved: true`; `c`, `H`, `A`, `R` as in decision 30, exact in `BigInt`. An amount over 100,000,000,000 that comes out of it makes
   the account not computable: that fails closed and is right. Rows and `edits` as today. Why not "return the item unchanged": the platform
   may start anew, and then 1,000 a day read to the 18th and the same end day on the 20th can cost 33,000, not 30,400.
3. **A pause that does not work yet** (`itemAfter`): a `set_budget` on an item that is not active raises each row over 0 of the
   days `t0` to `t1` to at least `b'`. A row of 0, and a day without a row, stay as they are.

Nothing may become lower than before the step, in any range.

## The cases, before the code

By hand from the text first, each with its `why` (the `why` of a spend case says whether the item has an end day). Zone UTC, `b` 1,000,
end day 10 February, active since 1 January, 2,000 a day read to the 3rd, change on 5 January 12:00, unless said. Before `c`: 6,000 read,
2,000 for the 4th. The planner's answers, for you to check after your own; January, in brackets the old rule:

| Case | `since` | January |
| --- | --- | --- |
| Google, Microsoft: raised to 2,000 | 5th, 1,000 | 8,000 + 4,000 + 27 x 2,000 = 66,000 (64,000) |
| Google: 2,000 cut to 1,000, 4,000 a day read | 5th, 2,000 | 12,000 + 4,000 + 4,000 + 27,000 = 47,000 (the same) |
| Google: to 5,000 at 23:45 | 6th, 3,500 | 8,000 + 10,000 + 10,000 + 26 x 5,000 = 158,000 (155,000) |
| Google: 3,000 at 9:00, 2,000 at 14:00 | 5th, 3,000 | 8,000 + 6,000 + 54,000 = 68,000 (the same) |
| Google: 2,000 at 9:00, 3,000 at 14:00 | 5th, 2,000 | 8,000 + 6,000 + 81,000 = 95,000 (93,000) |
| Google: 2,000 at 9:00, end day moved at 14:00 | 5th, 2,000, moved | 66,000 (the same) |
| Google: end day moved at 9:00, 2,000 at 14:00 | 5th, 1,000 | 66,000 (64,000) |
| Microsoft, Google: to 2,000 on 31 January 23:45; **February** | 1 Feb, 1,000; 3,400 | 4,000 + 56,000 = 60,000 (58,000); 62,800 (the same) |
| Meta: 1,000 a day read to the 10th, to 2,000 on Wednesday the 13th | 13th, 1,000 | 10,000 + 3,500 + 3,500 + 8,500 + 2 x 14,500 + 3,500 = 58,000 (56,250) |
| Google: never ran, paused, set to 2,000 and started on the 1st; the 2nd; the 3rd | `p` 0 | 66,000 (62,000); 64,000 (62,000); 62,000 (the same) |

Sent again. Active since 10 January, 2,000 read for the 10th:

| Case | `since` | January |
| --- | --- | --- |
| Google: the same end day on the 12th, noon | 12th, 6,500, moved | 2,000 + 2,000 + 13,000 + 20,000 = 37,000 (26,000; the page allows 30,400) |
| Google, Microsoft: the same budget on the 12th, noon | 12th, 6,500 | 37,000 (the same) |
| Google, Microsoft: the same budget on the 12th, 23:45 | 13th, 7,000 | 2,000 + 2 x 2,000 + 14,000 + 19,000 = 39,000 (28,000; without a new start 30,400 and 31,000) |
| Google: 10,000 cut to 1,000 on the 10th, nothing spent, the same end day on the 12th | 12th, 155,000, moved | 2,000 + 20 x 2,000 = 42,000 (24,000; 42,000 before it was sent) |
| Microsoft: the same end day | stays null | 31,000 (the same) |
| TikTok, 500: paused 23 January 19:00, 2,500 at 19:30 | row of the 23rd 2,500 | 3,125 for the day (625) |

**Old cases that hold the old rule**, in the planner's trial 25 and no other: spend: the four `E5`, `Meta: since with no budget before`,
`Meta: a raise that works after midnight, in a new week`, `Meta: since in a later week`; item: `Google: a budget change of an item paused today`;
guard: the two `Two raises of one campaign in one list`, five `Month end, ...` with the raise in New York, and in reasons.json and rules.json the ten
that raise to 1,200 (400 more each). Correct only these, each with its line
`Fixture corrected: <kind>/<case name>: <arithmetic, Q41.111 5c>` in docs/DECISIONS.md; `kept` compares names and lines. An amount only goes up.
**A verdict stays**: where a case sits on its limit (`This month: met exactly`, `passed by 1`, the same two for the total) the limit in its input
goes up by the same 400, so that "met exactly" stays true. Should another case change, find out why first. The reference follows the text, not
`src`: `Reference corrected: Q41.111: ...` and `Reference corrected: Q41.112: ...`. Each changed file of `src` needs its line too, because the script
does not know this step as an owner: `Mended: packages/ads/src/spend.ts: ...`, the same for `item.ts` and `budget.ts`.

## What must still agree

- `largestBudget`: the present budget is now a budget of its own kind, dearer than the next higher one, so `partsOf` must make it a part of its own
  (start parts at it and at the one after it). Trial without that: 2 of 675 small states gave 29 where 31 fits. Its comment and the one in `partsOf`
  say it. The numbers by hand in `budget-search.test.ts` change by this rule (E3's 42,022 becomes 42,024): the arithmetic goes beside them.
- `fundedUntil` asks for no move where the end day is that day already; it stays so. `largestDaily` and `largestMovableDaily` keep every number.
- `guardChanges` judges with `itemAfter`: a budget or end day sent again can now be refused where nothing is free, at Google. That is
  right: nothing is lost by not sending it. Pauses pass as before. `watchSpend`: no fixed case changes; `near` can come earlier after a raise.

## Look at this too (the reviewer as well)

A campaign is paused for days, its budget is cut from 1,000 to 200, and it is started on the same day. The simulator counts the highest budget of
the day, also while paused (TikTok: "125% of your highest daily budget for that day"): 1,250. The kernel counts 250. Decided for now: the caller
starts it on a later day (decision 30). If `itemAfter` can cover it by a small stricter rule without a new member and without refusing a healthy
start, do it; else write why not. Either way one decision line, and the report line `Cut while paused: `.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases spend TADKS15B`, `... cases item TADKS15B`, `... cases guard TADKS15B`, `... run spend item guard watch`
  and `... kept spend item guard watch` pass
- `... spot item watch budget turns`, `... signatures guardChanges worstCase largestDaily fundedUntil watchSpend`, `... exports all`, `... hardlimit`
  and `... speed 4` pass. **Not `spot spend` and `spot guard`**: they hold five numbers of the old rule (below), and nobody here changes that script
- **the simulator against `worstCase`** (`raise.test.ts`), at least 1,000 generated stories for each of the six platforms in several tests:
  1 to 4 changes in a story, raises (x 1.2, 2, 5) in at least half of them, cuts, end days moved nearer and later, budgets and end days sent
  again, a pause with a raise in the hour after it; three zones, many changes in the last hour before and the first after a midnight, some
  over a month end; confirmed at once or up to 40 minutes later; greed `max` in two of three. After each change, at the confirmation, an hour, a day
  and some days later, with the figures the reader has then: what the platform spends by the end of this month and of the next, if nothing
  more is changed, is never over `minor` and `nextMinor`: **0 above**. Also while the change is in flight: the item as it is, with the `days` of
  `itemAfter(item, action, { sentAt, confirmedAt: now, ... })`, as the caller owes it (Q41.110). The planner's trial: 0 of 12,000 stories
  per platform, with pauses and starts too, but for the case under "Look at this too"
- the test can see: with `f x p` in place of `f x max(p, b)` at least one story each at Google, Meta and Microsoft is above; with the old
  `itemAfter` for a change that changes nothing at least one at Google and at Microsoft. In at least a third of the looks the platform reaches
  99 % of the worst case
- **sent again never lowers** (`resent.test.ts`): on at least 1,000 inputs of `madeAccount` per platform, `worstCase` after the same budget, and after the
  same end day, is in all three figures at least the one before, or null. Left out only: `since` null with two different budgets over 0 in one week
  (Meta, TikTok; `itemAfter` never leaves such an item)
- nothing lower than before: by hand against the `src` of HEAD, at least 10,000 generated inputs, `worstCase` in all three figures: 0 lower (report line
  `Never lower: `)
- `largestBudget` against trying every value: at least 200 more small states with a budget changed earlier on the same day, up and down; and the tests
  of `budget-search.test.ts`, `funded-until.test.ts`, `guard-limits.test.ts`, `later.test.ts` pass with every case, seed and count as it was
- the report has the lines `Never lower: `, `Cut while paused: ` and `Plan changes needed: ` with the five numbers of `tadk-checks.mjs` that the track session
  has to change before TADKS18: `SPOT.spend` E5, Google 36,400 to 36,800, Microsoft 36,400 to 36,800, Meta without an end day 37,100 to 37,450, with one
  37,400 to 37,750; `SPOT.guard` "month end, both in January" 100,800 to 103,100. Check each by hand. This is no reason for `STATUS: BLOCKED`
- `... time 22`, `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The simulator, the watchdog's rules, histories (TADKS16). A new member of `since`.

**Fable owed**: independent review of the three rules (money): can a platform still spend more than the worst case on the day of any change, is
there a change that lowers it wrongly, and does the test see both?
