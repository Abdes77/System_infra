# TSI0S05 · Harm, tenants, failures

## Outcome

Three calculations answer whether the new version is worse than the old one: `harm` for figures of case units, a bound that may be looked at as often as one likes; `harmOfTenants` for the three comparisons of whole tenants; `splitByChance` with its table `splitLeast` for counted failures. All later guards rest on these numbers, so each is checked against a second calculation that shares no code with it.

## Read

- packages/automations/src/contract.ts (`Total` to `burstLeast`), `src/harm.ts`, `src/tenants.ts`, `src/split.ts`
- docs/design/part-44.md lines 257 to 268 (the split), 276 to 299 ("Worse", exactly; grades), 334 to 340 and 370 to 381 (tenants)
- packages/automations/test/cases: `load.ts`, `numbers.json`, and the runners `harm`, `tenants`, `split`

## Owns

- packages/automations: `src/harm.ts`, `src/tenants.ts`, `src/split.ts`, new `src/student.ts` (the distribution function); `test/harm.test.ts`, `test/tenants.test.ts`, `test/split.test.ts`, `test/reference.ts` (the independent calculation)

## Do not change

- packages/automations/test/cases (the specification of this step), `src/contract.ts`, `src/index.ts`, every other file of `src` and `test`. When cases contradict the design: build everything else first, run every check, and then report **all** wrong cases at once, `STATUS: BLOCKED` and for each a line `Case wrong: <id>, <clause>, <why>`; never edit one.

## Rules

**Q44.106.** For each counted, finished unit, `p` the share of the draw, `m` the old version's mean before the trial, `w = 4p(1−p)`:

    h =  w · (m − y) / p        for a unit of the new version
    h =  w · (y − m) / (1 − p)  for a unit of the old version

"Computed from totals: for a unit `y`, the sums over units of `h` and `h²` follow from `n`, `sum`, `squares`, `mean` and `share` of each stage. For `better: 'less'` the sign turns." With `t` finished units over all stages and both versions, mean `H` and standard deviation `s`, `a = 0.05 / 4` always (never the number of figures):

    r = sqrt((−2·ln(2a) + ln(1 − 2·ln(2a))) / 500)
    L = H − s · sqrt( 2(t·r² + 1) / (t²·r²) · ln(1 + sqrt(t·r² + 1) / (2a)) )

- `harm` is `H`, `lower` is `L`, `worse` is `enough && L > 0`. `s` divides by `t` (plan P12); a variance below zero by rounding is 0. No unit at all: `harm` 0, `lower` −Infinity, `enough` false.
- "`enough` is false below 50 finished units in either version, below 30 of the rarer outcome expected in either (type `share`: `n · min(m, 1 − m)`), or below 30 ratios that are not zero (`nonZero`); for grades only the 50 count." `n` is the sum over the stages handed in. Round `n · min(m, 1 − m)` to 9 decimals before comparing: `150 · (1 − 0.8)` must be 30 (P14).
- `TypeError`: a share that is not inside 0 to 1 ("a stage with a share of 0 or 1"), a grade with a share other than 0.5, a ratio without `nonZero` (P13), a number that is not finite, `n` not a whole number from 0.
- Export from `harm.ts`, for S06 and not from `index.ts`: `UNITS_LEAST = 50`, `RARER_LEAST = 30`. If KSI 2 (S07) misses its target, the 30 is raised there and nowhere else; `a` stays.

**Q44.107.** "`harmOfTenants`: one-sided Welch test at 0.01, `enough` from 15 on each side." `worse` is `enough` and the new version's mean change is worse (`more`: lower; `less`: higher) with a one-sided probability of at most 0.01, degrees of freedom by Welch and Satterthwaite. Both variances zero: `worse` when the means differ in the bad direction. The caller's part stands in the comment above the function: a change is `(after − before) / before`; a tenant whose `before` is zero is not handed in, nor is tenant number one, which was placed and not drawn; a tenant that left arrives with the worst change (−1 for `more`, +1 for `less`) at the end of the stage in which it left and has no arm in later stages. To the function −1 and +1 are numbers like any other. "The distribution function is computed in the package and tested against printed values": Student's t through the incomplete beta function (continued fraction) in `student.ts`.
"`tenantsOnNew` gives 5; 15 % rounded up; 50 %; all but the larger of 20 and 10 %." In whole numbers, no `0.15 * total`: `ceil(15 · total / 100)`; `floor(total / 2)` (P16); `total − max(20, ceil(total / 10))`; every answer kept between 0 and `total`. Its comment says: "the arm of a tenant is `place < tenantsOnNew(stage, tenants)`", places counted from 0, so in stage 1 place 4 is new and place 5 old. The order (`tenantOrder`) is S06's.

**Q44.108.** "`splitByChance(newCount, oldCount, share)` is the probability that at least `newCount` of all fall on the new version if both were equal (binomial, summed in logarithms; right to 1e-9 up to 10,000). `splitLeast(share)` …: for 0 to 200 failing units of the old version the least number of the new one, at least 3, with a probability of at most 0.001. Fixed points: 5 % gives 3, 3, 4, 7 for 0, 1, 5, 20; 15 % gives 4, 5, 7, 13; 50 % gives 10, 13, 22, 46; 90 % gives 66, 88, 154, 352."
- 201 whole numbers, frozen, never falling. `TypeError` for a share not inside 0 to 1 and for counts that are not whole numbers from 0. `newCount` 0 gives 1.
- One call of `splitByChance` takes microseconds with small counts (S07 makes many millions): no table of factorials built per call, no module state that changes.

**Existing code.** `packages/ads-signals/src/split.ts` is another subject. No package has the bound; `simple-statistics` is in the catalog but not in this package. The tests need no library but `fast-check` 5.

## Done when

- `node autobuild/steps/tsi0-checks.mjs tests cases/harm.run cases/tenants.run cases/split.run harm tenants split cases/define.run cases/content.run cases/limits.run cases/choose.run define content limits choose pure surface` passes (one vitest run of `packages/automations/test/<name>.test.ts`; in a worktree made before S03 and S04 only those that exist there and are yours, plus `pure` and `surface`); every case unchanged
- `test/harm.test.ts` holds: `test/reference.ts` works `H`, `s` and `L` out **unit by unit** from the two lines above (no totals, imports nothing of `src`) and agrees to 1e-9 relative on at least 300 generated trials over 1 to 4 stages, all three types and both directions
- the formula was checked against the paper (arXiv 2103.06476, the one-sided asymptotic confidence sequence and the choice of `r` for `t* = 500` at `2a`). Try the web fetch tool; when the paper cannot be reached, write in the report `Paper: not reached`, derive the one-sided form in ten lines from what you know of it, and leave it to the reviewer
- `test/tenants.test.ts` holds: the one-sided 1 % points of Student's t as printed in every table (31.821 for 1 degree of freedom, 6.965 for 2, 3.365 for 5, 2.764 for 10, 2.528 for 20, 2.457 for 30, 2.390 for 60, 2.358 for 120) give 0.01 to three digits; `tenantsOnNew` for every total from 134 to 5,000 never falls from stage to stage
- `test/split.test.ts` holds: against exact fractions in `BigInt` (share as a whole number of hundredths) to 1e-9: many small counts, and only about six points between 1,000 and 10,000, among them 10,000; the whole table of the shares 5, 15, 50 and 90 % against that reference, each value the least one. Each `it` takes about 1 s at most alone; build the reference row by row, not each sum anew
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step. No review of its own: the Fable review of S06 reads it.

## Out of scope

- Deciding what is sent back (S06), the simulation (S07), the table in SQL (TSI3).
