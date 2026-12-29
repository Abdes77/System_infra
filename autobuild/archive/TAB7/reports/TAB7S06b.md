STATUS: DONE

`node tools/kpi/experiment-rules.mjs --only KTB6` plays 100,000 random histories (seed 4307): none breaks a rule. `--plant all` finds 16 of 16 planted faults. Nothing in `packages/experiment-rules/src` had to be repaired.

## Done when

1. `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0, `KTB6: target met; 0 of 100,000 broken`, 22.4 s on one thread (limit 60 s).
   `node tools/kpi/experiment-rules.mjs --plant all --gate`: exit 0, `16 of 16 found`, 0.8 s.
2. `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts`: `Test Files 15 passed (15)`, `Tests 311 passed (311)`. The tool's test alone (45 tests): `Duration 8.58s` and `7.46s` in two runs, including the global setup.
3. `autobuild/kpi.json` has `KTB6` (value 0, `pass` true) and still `KTB5` (value 14.49, `pass` true); `docs/KPI_LOG.md` has one row of KTB6, step TAB7S06b.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. An earlier lint run failed on `.vitest/json/output.json`, which my own test run with the JSON reporter had written; I removed that folder. The repository's typecheck covers neither `tools/kpi` nor the tests of the package, so the new files are not type-checked.

As section 12 of the track's rules says, the full `pnpm verify` was not run.

Wrong cases: none. There is no `disputed.json`.

## Counts in the 100,000 histories

- event: start 201,719, draw 155,404, winner 292,030, worse 119,358, act 575,740, list_emptied 18,675, made_incomplete 27,820, new_currency 46,349, limits_saved 180,550, limits_late 75,030, reads_fail 94,632, switch 103,890, watcher_silent 53,721, version_dropped 55,259, mode 159,261, applied 38,610, touch 63,476, undo 17,633, time 591,457
- `why`: no_test 38,884, off 26,296, returning 13,893, not_taking_part 112,476, paused 138,048, dropped 18,907, refused 24,361, drawn 176,924, none_allowed 25,951
- `do`: stay 392,105, drop 20,446, wait_for_staff 48,693, apply 5,746, return 13,319, warn 1,422, end 89,789
- `as` of end: applied 11,167, no_better 39,898, no_difference 16,835, undecided 11,327, broken 6,396, declined 4,166

Only events that did something are counted.

## The planted faults (seed 4307)

| Fault | Rule | History |
| --- | --- | --- |
| leads-differ | 4 | 13 |
| kind-staff-first | 4 | 86 |
| waiting-applied | 4 | 101 |
| worse-too-few | 7 | 51 |
| empty-list-stops | 7 | 0 |
| incomplete-applied | 4 | 25 |
| dropped-given | 2 | 12 |
| silent-watcher | 2 | 17 |
| newer-limits | 2 | 7 |
| old-reading | 2 | 3 |
| in-use-unchecked | 1 | 1 |
| missing-fact | 1 | 10 |
| currency-no-value | 1 | 5 |
| return-waits | 8 | 180 |
| undo-wrong | 8 | 150 |
| dropped-applied | 2 | 1026 |

A fault counts as found only when the judge names the rule that the mistake breaks. Rule 5 has no fault in the spec's list; the tool's test plants writes to handed-in values and changed limits, mode, goal and version, and the judge names rule 5 for each.

Outside the repository I also tried 11 other mistakes over 3,000 histories each (the switch ignored, a wanted return ignored, an older list not pausing, a paused act giving nothing, and so on). All were found. They are not kept.

## For the reviewer (S07)

- The first runs reported 118 broken histories of 5,000. All of those looked at were an error of the judge, not of `src`: it did not count a missing or empty currency as a missing fact for a limit per currency (rules section 7, and the TAB7S04 line in `docs/DECISIONS.md`). After that repair of the judge there were none.
- Some faults are not named by the text of design 5.7 (the two leads that differ; worse without enough units). Which rule they are counted under, and what the judge asks beyond the text for rules 4, 7 and 8, is in the `TAB7S06b` lines of `docs/DECISIONS.md`.
- The judge checks `enough`, the direction of a lead and whether two leads agree with its own arithmetic. It does not check the size of the confidence bound: that is KTB5 and the frozen reference.
- The judge takes the sums of the units from the engine (the input of `verdictOf`), so a mistake in the engine's own adding would not be seen.
- `histories.json` holds the shortest history of each planted fault. `histories.test.ts` plays each with the real code (no rule broken) and with its fault (the rule broken, and no single event can be left out). The proof found no broken history to add. I made the file once with a scratch script from `findFault` and `shorten`, both in the repository.

## Rule 14

Specific to this product: no search, as the brief says. No dependency added, no file copied.

Deviations:
- One expectation of the S06a test changed: without `--only` the command now runs KTB5 and KTB6, so `parseArgs([])` answers both, and `--fault half-bound` narrows it to KTB5. `--fault half-bound --gate` still misses as before (36.6 % wrong winners).
- "Inputs are frozen and compared": everything handed to the package is frozen, so a write throws and is reported as rule 5; what is compared is the engine's limits, mode, goals and versions with the judge's own copy after every event, not each input before and after a call.
- Time over 60 s follows KTB5: up to 120 s it is missed on time only (`pass` false, `--gate` exits 0), above that `--gate` exits 1.

Skipped: none.
