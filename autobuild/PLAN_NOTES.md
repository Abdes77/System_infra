# Plan notes, track TSI0

For the orchestrator, the reviewers and TSI0S09. Design: `docs/design/part-44.md`. No builder edits this file.

## How the run goes

- **Order and side by side.** S01, then S02. Then S03 and S05 may be built at the same time; then S04 (needs S03's `checkContent`) and S06 (needs S05). They own different files and nobody but S01 touches `src/index.ts`. S06 depends on S04 too, because its review covers all of `src`: S06 may be **built** beside S04, its review starts only after S04 is done. S07 needs all. S07's measurements (4 CPUs for a minute) and S08's `pnpm verify` run with nothing beside them.
- **Gates** (`autobuild/CHAIN_C.md` difference 8 and the spec): S01 to S07 and S09 have `skip_verify` and run their own checks plus typecheck, lint and check. The one full `pnpm verify` is TSI0S08's gate, limit 1,000 s. If it runs out of time with every test passing, decision 5 of `autobuild/CHAIN_C.md` holds; if a test outside the track is red, difference 12 of `autobuild/CHAIN_E.md`. Never a raised limit.
- **Review F** (S06, S07) runs on Fable at high only while the account's Fable usage of the week is under 70 %. Above that: Opus, high, and a line in `autobuild/FABLE_OWED.md` with the track and the step.
- **A case that is wrong.** Case files are protected from S03 on. A builder that finds a case that contradicts the design reports `STATUS: BLOCKED` with a line `Case wrong: <id>, <clause>, <why>`. The orchestrator then has the case corrected by a separate change of its own (Opus, high, sees the case, the clause and the design, not the builder's code), reviewed by another agent, and commits it before the step goes on. The same holds for `src/contract.ts`.
- `src/contract.ts` and the cases are the only things later tracks may take as fixed; the split of the other files is this track's own.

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
- P20. A test that names the old version the winner ends as `no_better`, like "no difference".
- P21. While a figure is worse, `nextStep` answers `stay`, `figures`, in stage 4 too: sending back is `shouldReturn`'s, and the trial must not end before it.
- P22. A stale or future clock mark of the tick gives `stay`, `figures`. The end after 90 or 150 days does not need a fresh one.
- P23. `differences` throws `TypeError` when the two contents do not have the same parts: its type has no value for a part that is missing.
- P24. KSI 2, offsets: 10,000 trials per rate, the offsets 0, +2 and −2 points in turn, true rates kept inside 0.1 to 99.9 %; `most` at 5 % of units (the spec gives no rate). Stages 1 and 2 end at their caps; stages 3 and 4 have the 3,000 and 5,000 units of design 5.4, because their caps do not exist and the count of failures has no bound in time. A busy run (60,000 units each) is printed and not gated.
- P25. KSI 2, halved result: such a version never wins, so it never reaches stage 4: its 8,000 units after stage 2 are all in stage 3. 1,000 trials for each rate **and** each offset. Measured when planning: at 5 % with a mean 2 points lower 97 %; with 3,000 and 5,000 units over stages 3 and 4 only 85 %. So the row 5 % of the design's table does not hold for a mean that is 2 points lower.
- P26. KSI 2, breakdown: the median of 15 minutes is for a breakdown that begins at 10:00 on a working day in office-hour traffic. With a peak hour the design itself gives 8 to 41 minutes; that is printed, not gated.
- P27. The 8 planted faults: rules 1 and 4 share one, rule 5, 2, 3, 6, 7 and 8 have one each, and the burst against the mean is the eighth. Rule 6 is tested as far as it is pure: a second tick on the facts after a move changes nothing.
- P28. `node tools/kpi/automations-kernel.mjs` writes `autobuild/kpi.json` and `docs/KPI_LOG.md` only with `--record`, so that gates do not fill the log.

## Measured when planning

A throw-away simulation (not in the repository) with 30, `a = 0.05/4`, 10,000 trials per rate and offset, the units of P24: four figures together at most 3.0 %, each count at most 3.3 %, all causes together at most 12.7 %; halved result found in at least 97 %. So the 30 is expected to hold. One core made about 2,000 trials a second.

## Warnings of `ab.mjs validate`

- "no step of kind harden": the whole track is guards; S06's review covers all of `src` and S07 attacks it with planted faults.
- "the last step should be kind accept": the spec's outline puts the documents after the acceptance; S09 changes only documents and runs `check` itself.
- "milestone M2 has 4 steps but no integrate step": S06's review reads all of `src` (S03 to S06) together, S07 runs it together.
