# Plan notes, track TSI0

For the orchestrator, the reviewers and TSI0S09. Design: `docs/design/part-44.md`. No builder edits this file.

## How the run goes

- **Order.** `ab.mjs` builds one step at a time in plan order: S01, S02, S03, S04, S05, S06 (after S04 and S05; its review covers all of `src`), S07, S08, S09. The measurements of S07 and S08 and the gate of S08 have the machine to themselves.
- **S05 may be prepared early**, and only S05, once S02 is done. (1) `git worktree add <scratchpad>/tsi0-s05 HEAD` and `pnpm install --frozen-lockfile` in it. (2) An agent on Opus, high, gets the brief of S05 with that folder as its repository; it commits nothing and runs no `ab.mjs` and no full verify. (3) S03 and S04 go on in the main tree. (4) When `next` has **issued** TSI0S05, and not before, no builder is started; copy the files its brief names under "Owns" and `autobuild/reports/TSI0S05.md` from the worktree into the main tree, then run the gate. Copied earlier, they would end up in another step's commit. (5) If the case files or `contract.ts` changed since (1), the agent brings its worktree up to date before (4). (6) `git worktree remove`. If the gate fails, the next attempt is an ordinary builder in the main tree.
- **Gates** (`autobuild/CHAIN_C.md` difference 8 and the spec): S01 to S07 and S09 have `skip_verify` and run their own checks plus typecheck, lint and check. The one full `pnpm verify` is TSI0S08's gate, limit 1,000 s. If it runs out of time with every test passing, decision 5 of `autobuild/CHAIN_C.md` holds; if a test outside the track is red, difference 12 of `autobuild/CHAIN_E.md`. Never a raised limit.
- **Review F** (S06, S07) runs on Fable at high only while the account's Fable usage of the week is under 70 %. Above that: Opus, high, and a line in `autobuild/FABLE_OWED.md` with the track and the step.
- **A build never runs on Fable.** The third attempt of an Opus step, the fourth of any step and every `retry` name `fable`, because it is the top of `models` (which must list it for the reviews). Start such a **build** action on `opus` at `high`, everything else as printed (the rule of `autobuild/CHAIN.md`, "When Fable is at its usage limit", for a retry); no line in FABLE_OWED is needed for it.
- **A wrong case.** Case files and `contract.ts` are protected from S03 on. A builder finishes everything else and names all wrong cases in one report, `STATUS: BLOCKED`. Then:
  1. Run the gate as usual; it answers with `rescue`. The partial work stays in the tree.
  2. An agent on Opus, high, sees the named cases, their clauses and the design, not the builder's code, and corrects the cases or says that they are right.
  3. A second agent on Opus, high, that saw neither works the changed cases out again.
  4. `git commit -m "TSI0: cases corrected (<ids>)" -- packages/automations/test/cases` and nothing else (for `contract.ts` likewise, that one file). This is the one named exception to ORCHESTRATOR.md, "commit ... yourself"; it is safe only here, in the phase `rescue`, when no guard is armed.
  5. Run the step's own checks. All green, or red only where the agent said the case was right: `node autobuild/ab.mjs retry`, one attempt with the work still in place. Anything else red: replan, below.
- **What a second BLOCKED does** (read in `ab.mjs`: `gaveUp`, `fail`, `cmdRetry`). A step has one rescue. After `retry` a second BLOCKED, or a single red gate, **blocks the step at once and skips every step that needs it**, here the rest of the track. So before the gate of a retried step, read line 1 of its report and run nothing that would count: is it not `STATUS: DONE`, let the same agent go on. **Replan** is the safer road when more than the cases is open: the step comes back as `TSI0S04a` (and so on) with the corrected brief and four attempts; the partial work lies in `autobuild/failed/<id>.patch`, and the brief says to apply it first. While that new step runs and has not been gated, `pause`, then `replan`, corrects it once more. Repoint `depends_on`, and the step ids inside `autobuild/steps/tsi0-checks.mjs` (`src-changes`, `readings`).
- `autobuild/steps/tsi0-checks.mjs` holds the checks of the gates; it is protected in every step.
- `src/contract.ts` and the cases are the only things later tracks may take as fixed; the split of the other files is this track's own.

## For Review F of S06, found while building (read with the "For the reviewer" section of its brief)

- `fc.assert` of fast-check 5.0.1 answers a promise. The tests of S03 (`define.test.ts`, `content.test.ts`, `limits.test.ts`) do not await it, so a property that fails does not fail its own test. The reviewer awaits them (these files are not protected in a review) and says what the properties then find.
- Case choose-044 (`autobuild/reports/TSI0S02.review.md`, "For Review F"): stage 4, the tenant takes part no more, the unit was drawn for the old version. Judge it.
- `autobuild/reports/TSI0S03.review.md` lists ordinary texts the rule table refuses; `TSI0S04.md` and `TSI0S05.md` list their deviations. Judge those that touch a guard.

## Decisions of the plan

Each is a gap or a contradiction of the spec against the design, settled by the stricter or safer reading. TSI0S09 copies them to `docs/DECISIONS.md`.

- P1. The rule "3 tenants or 5 %" (design 5.4, D60) has no place in contract 7.1. It becomes a field of `ReturnFacts` (`switched`) and is decided by `shouldReturn` with the cause `burst`, code `tenants`: all deciding rules are in the package, and no export is added. In whole numbers: 2 while fewer than 10 tenants are active, else at least 3 and `20 · tenants >= active`.
- P2. `shouldReturn` and `nextStep` get totals and compute `harm`, `harmOfTenants` and `splitByChance` themselves; the caller hands in no verdict of its own. So a caller cannot get a guard wrong.
- P3. Several `mayAct` refusals: `never`, then `fact_missing`, then `output`, then `most`, and inside one kind the order of the definition. The spec does not place `fact_missing`; a touch is the more serious answer, and a missing fact is a failure like `output`.
- P4. A staff value of a type the comparison cannot use refuses with `fact_missing`; only a value that is not there does not refuse.
- P5. `drawOpen` is also false when the trial's rows do not fit each other: in stage 1 to 3 the version in use is not `against`, in stage 4 it is not the candidate, or one of the two is `refused` or `returned`. `choose` then takes the trial as over. Design 5.5 ends the trial in that case.
- P6. The condition "the version in use is not from code with another hash" holds for the draw in stage 4 too (design 5.8: "such a unit is not drawn"); the spec names it for stage 1 to 3 only. Else only the old side would be counted.
- P7. `drawOpen` is false for a tenant that is not in the order of a trial over tenants (`tenants` set, `place` null): design 5.5, "new tenants ... are not counted".
- P8. `Choice.counted` is false on **both** sides while the trial does not give the new version out (freeze, silence, revision, `takesPart`). Read by the letter, Q44.105 would count the failures of the old side alone in that time, which weakens the split; design 5.4: "none is counted, on either side". A closed draw because the cap is reached does not count as that: units drawn earlier go on being counted.
- P9. `why` is `watch_silent` in stage 1 to 3 only for an `arm: 'new'` that would have got the candidate if the watcher had been heard; every other unit there gets `old_in_trial`.
- P10. The base of the process always has the number 0 and the reason `base`, or `unreadable` when it is the last resort. A remembered version that cannot be read gives the base, never the remembered previous one.
- P11. A time that cannot be read counts as silence.
- P12. The standard deviation in the bound is that of the paper (divided by `t`, not `t − 1`).
- P13. `harm` throws `TypeError` also for a grade with a share other than 0.5 and for a ratio without `nonZero`; both would otherwise answer "not enough" for ever.
- P14. Comparisons of `n · min(m, 1 − m)` with 30, and the values before `ceil` in `stageMost`, are rounded to 9 decimals first: `1 − 0.8` is not 0.2 in a computer, and 80 % must behave as 20 %.
- P15. `splitLeast` ends at 200 old failures, the split does not: above 200 `shouldReturn` asks `splitByChance`. SQL has no row there, so there the tick is the only line. Measured when planning (10,000 equal versions, 5 % failing): 2.8 % sent back with the units of design 5.4, 5.2 % when stages 3 and 4 have 60,000 units each (4.1 % if the split stopped at 200). The stricter guard is kept.
- P16. 50 % of an odd number of tenants is rounded down; stage 4 keeps `max(20, 10 % rounded up)` on the old version. `tenantsOnNew` never answers more than there are.
- P17. A burst that is `elsewhere` holds back the burst only: touches, the split and a worse figure still send back (the design's last review). "The base never goes back" holds after a trial (`stage: null`); in a trial an older version is there to go back to.
- P18. `nextStep` waits for the times of **all** early figures and for enough units of **one** of them. In stage 3 it asks for the early figure too, as Q44.110 says and the table of design 5.5 does not.
- P19. `replace` needs the staff limits complete, also when the trial already is in stage 3 (design 5.2: "nothing replaces anything by itself"). A winner that waits for them ends as `undecided` after 90 days like any other trial.
- P20. A test that names the old version the winner ends as `no_better`, like "no difference"; both only when the stage has enough units of an early figure, as Q44.110 asks for every end of a stage.
- P21. While a figure is worse, `nextStep` answers `stay`, `figures`, in stage 4 too: sending back is `shouldReturn`'s, and the trial must not end before it.
- P22. A stale or future clock mark of the tick gives `stay`, `figures`. The end after 90 or 150 days does not need a fresh one.
- P23. `differences` throws `TypeError` when the two contents do not have the same parts: its type has no value for a part that is missing.
- P24. KSI 2 is measured as the spec writes it: every rate and offset by itself, `most` at 5 % of units (the spec gives no rate), true rates kept inside 0.1 to 99.9 %, in two traffics: busy, with 60,000 units each in stages 3 and 4, and quiet, with the design's 3,000 and 5,000. Both are held against 5 %, 3.5 % and 15 %.
- P25. KSI 2, halved result: the same two traffics as for equal versions, each offset by itself. Not chosen: all 8,000 quiet units in stage 3, which meets the target, because the traffic would then be picked for the target. Expected from planning: quiet, 5 %, two points lower, found in about 85 %, a miss.
- P26. KSI 2, breakdown: both hour patterns, 1, 2, 5, 20 and 200 tenants, means from 1 on, beginning at 10:00 in working hours and at 14:00 with the peak at 11:00. Misses are expected (a critic measured 35 to 121 minutes at a mean of 1).
- P27. The 8 planted faults: rules 1 and 4 share one, rule 5, 2, 3, 6, 7 and 8 have one each, and the burst against the mean is the eighth. Rule 6 is tested as far as it is pure: a second tick on the facts after a move changes nothing.
- P28. `node tools/kpi/automations-kernel.mjs` writes `autobuild/kpi.json` and `docs/KPI_LOG.md` only with `--record`, so that gates do not fill the log. `--record` runs the planted faults too, and KSI1 passes only with 8 of 8.
- P29. `counted` is false on both sides when this process cannot read one of the two versions of the trial (another `format` during a deployment, a content that fails the check): else one side would be counted alone. `drawOpen` cannot see that, so the caller does not draw a unit when `choose` with the arm `new` would not count.
- P30. Two limits may share a code when act, fact or comparison differ; the same code twice with the same act, fact and comparison is refused, because one of the two would be hidden.
- P31. While a trial is in stage 1 to 3, `shouldReturn` is asked twice: for the candidate with its stage, and for the version in use with `stage: null`, which stays under the rules of "Later" (three touches, the burst, "not one tenant alone").
- P32. A missed cell of KSI 2 is recorded as missed, with its number, in `autobuild/kpi.json`, `docs/KPI_LOG.md` and `tools/kpi/automations-kernel/misses.json`; `--gate` stays strict. The steps use `--gate-known`, which accepts only listed misses. Not chosen: changing a target or a constant of the design; the chain session was asked whether it wants that.
- P33. What the package cannot see is the caller's part and stands in the comments and in `docs/ARCHITECTURE.md`: the arm of a tenant, the change, who is not handed in, the leaver, and the close of a grade's draw at 60 pairs. An empty list of figures is an error in `nextStep` and none in `shouldReturn`.

## Measured when planning

A throw-away simulation (not in the repository) with 30, `a = 0.05/4`, 10,000 trials per rate and offset, the quiet traffic of P24: four figures together at most 3.0 %, each count at most 3.3 %, all causes together at most 12.7 %; halved result found in at least 99 %, but in about 85 % at a rate of 5 % with a mean 2 points lower. So the 30 is expected to hold in quiet traffic. In busy traffic a count at 5 % goes back in 5.2 % of equal versions (target 3.5 %): misses are expected there. Not simulated: the busy figures at every rate, the days, and the 60 seconds. One core made about 2,000 trials a second.

## Warnings of `ab.mjs validate`

- "no step of kind harden": the whole track is guards; S06's review covers all of `src` and S07 attacks it with planted faults.
- "the last step should be kind accept": the spec's outline puts the documents after the acceptance; S09 changes only documents and runs `check` itself.
- "milestone M2 has 4 steps but no integrate step": S06's review reads all of `src` (S03 to S06) together, S07 runs it together.
