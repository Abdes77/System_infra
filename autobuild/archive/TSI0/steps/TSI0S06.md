# TSI0S06 · Going back, going on

## Outcome

`shouldReturn` says whether a version goes back and why, `nextStep` whether a trial moves on, waits or ends. With them the package is complete: the owner's sentence "there should be built in mechanisms that avoid failures and can restore a previous version as soon as a problem is detected" rests on these two. The review of this step covers all of `src`, S03 to S06.

## Read

- packages/automations/src/contract.ts (`StageRule` to `StageFacts`, and the function signatures), `src/return.ts`, `src/stages.ts`, `src/order.ts`, `src/harm.ts`, `src/tenants.ts`, `src/split.ts`
- docs/design/part-44.md lines 219 to 274 (section 5.4, the table and its rules) and 342 to 386 (section 5.5)
- packages/automations/test/cases: `load.ts`, `starts.json` (`returnFacts`, `stageFacts`), `return.json`, `next.json`, the runners `return` and `stages`

## Owns

- packages/automations: `src/return.ts`, `src/stages.ts`, `src/order.ts`, `test/return.test.ts`, `test/stages.test.ts`, `test/order.test.ts`, `test/whole.test.ts`; delete `src/not-built.ts`

## Do not change

- packages/automations/test/cases (the specification of this step), `src/contract.ts`, `src/index.ts`; the files and tests of S03 to S05. When cases contradict the design: build everything else first, run every check, and then report **all** wrong cases at once, `STATUS: BLOCKED` and for each a line `Case wrong: <id>, <clause>, <why>`; never edit one. (The reviewer may repair any file of `src`.)

## Rules

**Q44.109, `shouldReturn`**, in this order, the first that holds. "Trial" is stage 1 to 4, "later" is `stage: null`: the version is on no trial of its own. While a trial runs in stage 1 to 3 the caller asks twice, for the candidate with its stage and for the version in use with `stage: null` (P31); so a version in use that touches a limit three times or bursts goes back during another version's trial too.

0. "The base never goes back": later and `isBase` skips 1, 2, 4 and the return of 3; only `elsewhere` can be the answer (P17).
1. **limit.** Trial: `touches.units >= 1`. Later: "touches of 3 units in 24 hours from at least 2 tenants". Code: `touches.code`.
2. **failures.** Trial only: "failing units of the present stage at or above `splitLeast`; the same for `most` and for each reason in `quietEnds`", in that order, the reasons as handed in. At or above is computed as `new >= 3 && splitByChance(new, old, share) <= 0.001`, so it also holds above 200 old ones (P15). Cause `failures`; code `failures`, `most` or the reason.
3. **burst.** Stage 4 and later. With a stage of 1 to 3 the question is about the candidate, and `burst` and `switched`, which are about the version in use, are ignored: they are judged in the other question. A burst is `burst.units >= burst.least` with `least` not null (code `burst`), or the rule "not one tenant alone" (code `tenants`): `switched` with fewer than 10 active: `tenants >= 2`; else `tenants >= 3 && 20 * tenants >= active` (P1). When `burstPutInUse` is set and `now` is at most 96 hours after `lastBurstAt`, the burst is not answered here but in 5.
4. **figure.** Trial: `harm(…).worse` for any of `figures`, over all its stages (`nonZero` added up), or `harmOfTenants(…).worse` for any of `tenantFigures`. Code: the figure's key.
5. A burst held back in 3: `{ stay: 'elsewhere' }`. Else null.

Empty `figures` and `tenantFigures` are no error here: the other causes are judged. `staff` is never this function's answer. The silent watcher is `choose`'s (S04).

**`burstLeast(highest, daysOfHistory, yesterday)`**: "`max(10, 3 · highest)`, at most `ceil(1.5 · yesterday)`, null when the automation has run for less than 7 calendar days"; `yesterday` null: no such limit; never below 10. `TypeError` for anything but whole numbers from 0.

**Q44.110, `nextStep`.** H = hours. *rule* = `STAGES[stage]`, with `tenantHours` when the unit is a tenant. *early* = the figures with `early`. *worse* = as in 4 above. *early time* = the longest `after` of the early figures (P18).

1. `frozen`: `stay`, `frozen`. 2. *worse*: `stay`, `figures` (P21).
3. **Stage 4**, "asks for no figure: `finish` after 14 days". `compares: false`: `finish` from 336 H, else `stay`, `time`. Cases: `finish` from 336 H and the early time. Tenants: from 336 H and the early time with `harmOfTenants(…).enough` of an early figure, or from 60 days without one; else `stay`: `time` while the times run, then `figures`.
4. **Stages 1 to 3.** *time*: the rule's hours and the early time have passed since `stageSince`; in stage 3 the `after` of the winner's figure too; for tenants in stage 1 only the 168 H. *fresh*: `readAt` is 0 to 30 minutes before `now`. *enough*: for cases `harm` with **the units of this stage alone** is `enough` for one early figure; for tenants in stage 1 always, else `harmOfTenants` `enough` for one early figure.
   - a. Stage 3, time, fresh, enough, verdict `none` or `old`: `end`, `no_better` (P20).
   - b. Stage 3, time, fresh, enough, verdict `new`: mode `show`: `end`, `waits_for_staff`; mode `apply` and `limitsComplete`: `replace` (P19).
   - c. 90 days since `trialSince` (tenants 150): `end`, `undecided`, `too_long`.
   - d. Cases: fresh, `full`, `unitsOpen` 0, `gradesWaiting` 0, not `paidOut`, not enough: `end`, `undecided`, `too_few_figures`.
   - e. Stage 1 or 2, time, fresh, enough: from stage 2 without `limitsComplete` `stay`, `limits_incomplete`; else `forward` to the next.
   - f. `stay`: `time` while time is missing; `limits_incomplete` when b failed on that alone; else `figures`.

**`stageMost(early, { mean, notZero })`**: "share `ceil(1.2 · 30 / min(m, 1 − m))`, ratio `ceil(1.2 · 30 / notZero)`, at least 60, null above 360 (then no trial begins); 360 for a grade". The quotient is rounded to 9 decimals before `ceil`: 0.8 gives 180, 0.1 and 0.9 give 360 (P14). The 30 is `RARER_LEAST` of `harm.ts`. A mean or part of 0: null.

**Q44.107, `tenantOrder(trialId, tenantIds, first)`**: "a shuffle from the trial's id (the same on every machine)"; `first` comes first when it is in the list, else it is ignored. The order of the input does not matter (sort by code units before shuffling); a repeated id is a `TypeError`. Fisher and Yates with a seeded generator of at least 128 bits of state filled from the whole id (whole-number operations and `Math.imul` only; `packages/ads-signals/test/random.ts` shows the style).

The early figures and the winner's are looked up in `figures` for cases, in `tenantFigures` for tenants. A time that cannot be read, or no early or no winner's figure there (except with `compares: false`), is a `TypeError` of `nextStep` (not of `shouldReturn`): the tick then moves nothing. Comment of `stageMost`: for a grade the caller closes the draw earlier, when 60 pairs are there to be graded.

## Done when

- `pnpm exec vitest run packages/automations` is green as a whole, all nine runners among it, every case unchanged
- `test/return.test.ts`, `test/stages.test.ts`, `test/order.test.ts` hold, with `fast-check` 5 (seed fixed), each `it` about 1 s at most alone: the rule of failures equals `splitLeast` on the whole table 0 to 200 for 5, 15, 50 and 90 %; more failures, touches or bursts of the new version never turn a return into none; `forward` never skips a stage and never comes with a worse figure, a stale mark or missing time; facts of the next stage with nothing counted yet answer `stay` (a second tick moves nothing); `tenantOrder` is a permutation, puts each of 20 ids in each place about equally often over 20,000 trial ids, and gives one stored order for a fixed id
- `test/whole.test.ts` holds: no text `not built` in `src`, and `src/not-built.ts` is gone
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` is not run in this step.

## For the reviewer (Review F: all of `src`, S03 to S06)

You did not see the work. Do not run `pnpm verify`, whatever your prompt says: only the commands of "Done when". Read **the files** of `packages/automations/src`, not the diff (it holds only this step), with the sections "Rules" of `autobuild/steps/TSI0S03.md`, `TSI0S04.md`, `TSI0S05.md` and this brief. S04 and S05 had no review: yours is the only one behind them. Judge in this order and write one paragraph for each in your report:

1. **First the rule "3 tenants or 5 %".** docs/design/part-44.md line 239: "**When it is not one tenant alone**: as soon as 3 tenants, or 5 % of those that used the automation in these 24 hours if that is more (2, while fewer than 10 use it), got this switch for the same version within 24 hours, the version goes back like by a burst. So a breakdown everywhere cannot hide behind one switch after the other." Its reason, docs/DECISIONS.md line 6237, D60: "Rejected: only a warning, because staff should have nothing to watch; sending the version back for all at once, because the others are well served; at 2 tenants whatever their number, because two odd websites on one day are ordinary." It was written after the last look of the design's reviewer and never simulated. Simulate it in a scratch folder: odd websites by chance (one, two, three a day among 10, 20, 60, 200 and 5,000 tenants) against a real breakdown that reaches the tenants one after the other. Are 3 and 5 % right?
2. **The hard limits** (`define.ts`, `content.ts`, `limits.ts`; design 5.1, 5.2): can any act pass a limit, any text pass that should not, can a `never` be weakened by a definition?
3. **The check before a version acts** (`choose.ts`; design 5.4 "Only units that were really drawn count", 5.6 to 5.8): can a returned, refused, unreadable, frozen or unwatched version run? Judge plan decisions P5 to P11 and P29 in `autobuild/PLAN_NOTES.md`, above all P8, which goes beyond the letter of the spec, and step 6 (an unreadable candidate gives `previous`, not the version in use).
4. **The automatic return** (`harm.ts`, `split.ts`, `tenants.ts`, `return.ts`, `stages.ts`): check the formula against the paper (arXiv 2103.06476) if it can be reached; judge P12 to P22 and P31, above all P15 (the split above 200 old failures).

Repair code that is wrong, with a test. A **number** of the design that you find wrong you name in the report under `Number wrong:` with your evidence; you do not change it, except as the spec's "Decided by default" allows (the 30 may be raised, `a` stays). A case that is wrong: correct it, with the clause, under `Case corrected:`.

## Out of scope

- Reading or writing any state (TSI1, TSI3), the simulation (S07).
