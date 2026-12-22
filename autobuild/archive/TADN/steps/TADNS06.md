# TADNS06 · Budget split

## Outcome

`splitBudget` shares a budget among campaigns by what they brought in: in small steps, inside each one's
minimum and maximum, leaving locked ones alone, in whole units, and never above the total. 10,000
generated splits show that no promise is ever broken.

## Read

- autobuild/SPEC.md: Q41.203, Q41.209
- autobuild/steps/TADN-contract.md: sections 1, 2 (points 4 and 5), 3, 4, 5 and 6
- packages/ads-signals/src/{types,defaults,check,number,index}.ts
- packages/ads-signals/test/cases-run.ts, test/cases/types.ts, test/random.ts, and the `splitBudget` part of
  test/reference.ts

## Owns

- packages/ads-signals/src/split.ts, its export line in src/index.ts
- packages/ads-signals/test/split.test.ts, split.node.test.ts, split-run.ts, split-generate.ts (S07 uses the
  generator again)
- docs/DECISIONS.md (`- TADNS06:` lines in the track's section)

## Do not change

- packages/ads-signals/test/cases/**, test/cases-run.ts, test/random.ts: the specification of this step.
  What to do when something of an earlier step is wrong: the table in contract section 4.
- src/types.ts, src/defaults.ts, and the functions of other steps.

## Interfaces

- `splitBudget(items, totalMinor, p?)`: Q41.202; steps 1 to 7 of Q41.209 in that order, `round6` only where
  they name it. One function per step inside `split.ts` keeps it readable; items are sorted by `id` first
  and never changed (work on copies).
- Why step 7 cannot go above T: the sum of the exact parts is T, each unit is the floor of a rounded part,
  and at the limits (10^12, 1,000 items) the rounding error of the whole sum stays far below 1. Every loop
  ends: each round of steps 3, 5 and 6 fixes or removes at least one item, and T is at most Σ hi.
- `test/split-generate.ts`: `splitCase(random, index): { items; totalMinor; p? }`, valid input only, with
  whole-number arithmetic (contract section 5): 0 to 12 items, now and then 200; amounts of 1 digit up to
  10^12; locked items, items without figures, 0 clicks with leads, equal scores, minimum equal to maximum,
  a quarter with other parameters (`maxShift` 0 and 1, `floor` 0 and 1, `weight` 0, `customerWeight` 0);
  totals below the minimums, between the bounds, above Σ hi, and exactly the locked sum.
- Tests beyond the cases, in both environments:
  - 10,000 generated splits (seed printed, one test per 500): Σ at most the total, locked items unchanged,
    every other result inside its lo to hi of step 4 when Σ lo is at most the pool, else 0 or inside its
    `minMinor` to hi, the unlocked results add up to T, every result a
    whole number and no `-0`, the same answer for shuffled items; `REFERENCE.splitBudget` has no
    disagreement;
  - a count per branch (locked, not enough money, item dropped to 0, floor applied, nothing to learn from,
    held at hi, held at lo, units left over, proportion compared by the reference), printed, and none
    is 0.

Rule 14 (autobuild/RULES.md): T17PS04 searched on 21 December 2026 (docs/DECISIONS.md): the npm packages
for largest remainders (`largest-remainder`, `largest-remainder-round`, `hare-niemeyer`) know no minimum,
maximum or locked part, and `src` may import nothing. So own code. Write this under `Rule 14:`; no
further search.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables splitBudget` and `… exports DEFAULTS splitBudget` exit 0
- `node autobuild/steps/tadn-checks.mjs tests split.test.ts:45 split.node.test.ts:45` exits 0 (every case of
  test/cases/splitBudget.ts and the 10,000 generated splits)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- docs/DECISIONS.md has `- TADNS06:` lines (the order when wishes collide; locked items above the total
  throw; without any lead the proportions stay; one unit too little lets all fall to their minimum; contract section 2, points 4 and 5)
- the report has the lines `Rule 14:`, `Corrected:`, `Splits:` (seed, count, broken promises, counts per branch) and
  `Time:` (one call with 1,000 items, by hand, under 1 s)
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- Which items are split and how often, and adding up locked items beforehand (TADP); the spending guard
  (TADK).
