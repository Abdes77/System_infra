# Review of TSI0S06 (Review F: all of `packages/automations/src`, S03 to S06)

Read: every file of `src`, the "Rules" of the briefs S03 to S06, design part 44 section 5, `autobuild/PLAN_NOTES.md`, the tests of S06 and of `choose`.

## Problems found and fixed

1. **Medium, correctness (`src/choose.ts`, S04).** A unit whose own arm's version this process could not read left the version in use. In stage 1 to 3 an unreadable candidate (another `format` during a deployment, a content that no longer passes `checkContent`) answered the version *before* the one in use, or the own base when that could not be read either, although the version in use could be read. In stage 3 that is half of all units. Nothing watches those two versions: no trial and no burst asks about them. Design 5.4 says "While it is not open, every unit gets the old version". Now such a unit gets what a unit without an arm gets: the old version in stage 1 to 3, the version in use in stage 4 while the watcher is heard; never counted. Rule 6 is unchanged where the version in use itself cannot be read, and in a silent stage 4 (choose-113: the unwatched new version does not run). Test: `choose.test.ts`, "leaves a version in use that can be read only when nobody watches it in stage 4" (fails on the old code after 11 runs). Line in `docs/DECISIONS.md`.
2. **Low, correctness (`src/return.ts`).** A burst fired with `burst.units >= burst.least` whatever the least: a least of 0 stored by mistake (a column default) would send every version back with no failing unit. Now never for fewer than 10 units (design 5.4, "at least 10 units"). Test added.
3. **Low, correctness (`src/return.ts`).** `burstLeast(5, 14, undefined)` answered `NaN`, which as a stored least means "no burst" for ever. Now `TypeError`; only `null` means "no day before". Test added.
4. **Low, tests (`test/define.test.ts`, `content.test.ts`, `limits.test.ts`, S03).** Five `fc.assert` were not awaited (fast-check 5 answers a promise; checked), so a failing property did not fail its own test. All are awaited now. The properties find nothing: 23 tests pass.

Case corrected: `choose-101`, Design 5.4 and plan P29, the candidate cannot be read: version 7 (`old_in_trial`), not version 6 (`previous`).
Case corrected: `choose-103`, Design 5.4 and plan P29, the same in stage 3.
Case corrected: `choose-105`, Design 5.4, candidate and the version before unreadable: version 7 (`old_in_trial`), not the own base.
Case corrected: `choose-112`, Q44.105 rule 3 and design 5.4, stage 4, old version unreadable, watcher heard: version 8 (`in_use`), not the own base.

Changed case file: `packages/automations/test/cases/choose.json`. Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) changed: none.

## 1. The rule "3 tenants or 5 %"

Simulated in the scratch folder (`/tmp/claude-0/s/504511910647/scratchpad/sim/sim.mjs`, not in the repository). Time in 10-minute pieces of office hours.

**By chance.** Odd websites arrive at random, one, two or three a day over all tenants together; a tenant that has the switch keeps it. Sound versions sent back within 14 days, 4,000 runs each:

| Tenants | 1 a day | 2 a day | 3 a day |
| --- | --- | --- | --- |
| 10 | 49 % | 88 % | 97 % |
| 20 | 70 % | 98 % | 100 % |
| 60 | 84 % | 100 % | 100 % |
| 200 | 0 % | 0.3 % | 3.6 % |
| 5,000 | 0 % | 0 % | 0 % |

Within one single day: 6 to 8 %, 27 to 31 %, 49 to 57 % for 10 to 60 tenants. Counted per tenant: when each tenant has an odd day twice a year, 1.5 % go back in 14 days with 20 tenants, 27 % with 60, 12 % with 80, 0 % from 200; six times a year: 20 % with 20, 75 % with 40, 97 % with 60, 36 % with 200. The rejected "2 whatever their number": 97 to 100 %. With 4 in place of 3: 10, 22, 38 % at one a day; with 5: 1.4, 4.5, 10.5 % at one a day, but 10 to 62 % at two and 28 to 93 % at three.

**A real breakdown** (failures from 2 % to 50 %, tenants reached one after the other over 1 to 100 office hours, sizes very different or alike, 1, 5 or 20 failing units per 10 minutes before, 200 runs each, 60 for 5,000 tenants; a tenant gets its switch as the design says, the burst works beside it):

- 5,000 tenants: the rule never answers. At most 2 of 5,000 tenants have enough units to get their own switch; 250 are asked for. 200 tenants: it answers in 0 to 38 % of the runs. In every run of both the burst sends the version back, when 16 to 41 % of the tenants are reached. With the burst left out the design's rule alone finds nothing at 5,000.
- 200 tenants with large ones (20 failing units per 10 minutes, very different sizes), spread over 10, 30, 50, 100 hours: back after 3.3, 10, 18, 41 hours (median) with 820 to 8,300 units failed; with "3 whatever" after 1.7, 4.2, 6.2, 10.7 hours and 270 to 710 units.
- 10 to 60 tenants with 5 or 20 failing units: the rule is the main way back (40 to 100 % of the runs), when 13 to 60 % of the tenants are reached.
- Not sent back within 3 days after all were reached: 10 tenants 19 to 35 % at 1 failing unit per 10 minutes, and 11 to 59 % at 5 when the spread is 30 to 100 hours; 20 tenants up to 11 %; from 60 tenants at most 1 %. What limits it there is the 24 hours (switches more than a day apart), and a higher number makes it worse: 10 tenants, 5 failing, 50 hours: 23 % with 3, 62 % with 4, 86 % with 5.

**Verdict.** 5 % is right against chance from 200 tenants on, and does no harm, but it finds almost nothing there: "a breakdown everywhere cannot hide" holds for many tenants because of the burst, not because of this rule. 3 is not right for 10 to about 80 tenants at the rates the brief names: at one odd website a day, half to five in six sound versions go back within two weeks, each costing at least 96 hours and a new trial. D60's own reason ("two odd websites on one day are ordinary") means about that rate. No single number repairs both sides: 5 holds chance at 1 to 10 % for one a day and loses the slow breakdown with few tenants. What decides is how often one tenant's switch fires by itself, which nobody has measured.

Number wrong: `3` tenants (design 5.4 line 239, P1) for 10 to about 80 active tenants, unless one tenant's own switch fires less than about once a year per tenant (20 tenants: 1.5 % in 14 days at twice a year). Evidence: the table above. Not changed. For TSI1 and TSI3: measure the rate of own switches per tenant before this rule sends a version back, or let it only warn until then.

## 2. The hard limits (`define.ts`, `content.ts`, `text.ts`, `limits.ts`)

No act passes a limit of a defined automation. `mayAct` reads own members only, once each; a fact or staff value that is missing, of another type, not finite, or that throws refuses with `fact_missing`; the order is `never`, `fact_missing`, `output`, `most`, the first of the definition inside one kind (P3, P4 right). A `never` cannot be weakened by a definition: `defineAutomation` refuses a `never` with a staff value, with both kinds of value, without `why`, with a value the comparison cannot use, and a doubled limit; the copy is deeply frozen, so nothing changes after the check. A version cannot touch a limit at all: `mayAct` does not read the content. An empty list as a fact passes `in` (nothing in it is forbidden): right. Noted, not changed: `mayAct` trusts that its definition went through `defineAutomation`; a hand-built definition with a `never` of the staff and no value would not refuse, so the server must hand in defined automations only. The texts: the S03 review stands; the ordinary texts the table refuses ("TOP 3", "8.00 - 17.00") cost the improver candidates and open nothing. The awaited properties (problem 4) confirm it.

## 3. The check before a version acts (`choose.ts`)

A refused or returned version never runs: `read` asks every row of the state with that number, for every answer. A frozen, silent, unplaced or not-taking-part unit never gets the candidate of stage 1 to 3, nor one on another revision or in another state than `trial`. An unreadable version is never answered; what it led to instead was wrong in two places (problem 1). P5, P6, P7, P9, P10, P11 are right and built as written. **P8** is right and needed: counting the old side alone while the new version is not given out would let old failures gather with no new ones beside them and make the split blind; design 5.4 says "none is counted, on either side", and a reached cap rightly does not stop the counting. **P29** is right for the same reason. **Step 6**: wrong by the letter for a version of the unit's own arm, corrected; right when the version in use cannot be read. S04's own additions (a version is out when any row says so; the version before is not answered when it is the candidate; `counted` asks the row in use too) are stricter and right. **choose-044** stays: both answers are accepted versions, nothing is counted, and only units drawn before the tenant left the trials keep the old version. Noted, not changed: a version in use is answered whatever its `state` says, except `refused` and `returned`; the pointer is the server's.

## 4. The automatic return (`harm.ts`, `split.ts`, `tenants.ts`, `student.ts`, `return.ts`, `stages.ts`, `order.ts`)

**The formula.** The paper could not be reached (arXiv is no allowed host; the GitHub repository of its code was refused). Checked another way: the bound is the one-sided normal mixture boundary, `sqrt(2(t·r² + 1)/r² · ln(1 + sqrt(t·r² + 1)/(2a)))` divided by `t`, and `r` is its tightest choice at 500 units for `2a`; the code is that formula letter for letter, the weights `4(1 − p)` and `4p` give a mean of `4p(1−p)·(old − new)`. Simulated with the package's `harm`, equal versions, looked at after every 10 units up to 8,000 (4,000 runs) and 60,000 (1,000 runs): called worse in 0.35 to 1.0 %, under `a` = 1.25 % in each of five settings. `splitByChance` against a direct sum over 3,000 random points: at most 1.8e-10 apart; all 16 fixed points of `splitLeast` hold; Student's t against printed values (2.624 at 14, 2.467 at 28, 2.390 at 60 give 0.0100; 1.812 at 10 gives 0.0500).

**Plan decisions.** P12 (divide by `t`), P13, P14, P16, P17, P18, P19, P20, P21, P22 and P31 are right and built as written; `shouldReturn` and `nextStep` judge "worse" by one function. **P15** is right: in stage 3 the table ends after about 20,000 units at 2 % failing, and a split that stopped there would no longer send back a version that fails twice as often; the price (5.2 % of equal versions in busy traffic against a target of 3.5 %) is S07's to measure. S05's rounding (1e-12, 15 decimals) is right: without it three of three at a share of 0.1 would not count. Noted, not changed: `shouldReturn` throws for a bad figure (a ratio without `nonZero`) after limit and failures were answered, so such a figure stops the burst and the figures of that tick, loudly; a `lastBurstAt` slightly after `now` still holds a burst back, which is right for two readings of one clock. `order.ts`: xoshiro128** as published, no bias of a remainder, sorted before shuffling.

## Rule 7

Nothing was copied: no row in `THIRD_PARTY.md` is needed. `order.ts` is the builder's own writing of two published algorithms.

## Commands, after the last change

- `pnpm exec vitest run packages/automations`: 23 files, 943 tests passed (all nine runners; the slowest `it` 0.54 s).
- `node autobuild/steps/tsi0-checks.mjs exists test/return.test.ts test/stages.test.ts test/order.test.ts test/whole.test.ts`: `tsi0 exists ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: the brief forbids it for this review ("whatever your prompt says").
