# Plan review, track TSI0

Round 1, findings handed over by the chain's orchestrator; answered by the planning agent. "Applied" names the place.

1. Applied: P24, S07. The busy traffic (60,000 units each in stages 3 and 4) is held against the targets at every rate and offset; the quiet one is the second reading. P15 stays: the split goes on above 200.
2. Applied: P25, S07. One traffic for equal and halved versions, in both sizes, each offset by itself. Expected miss: quiet, 5 %, two points lower (about 85 %).
3. Applied: P26, S07. Both patterns, 1, 2, 5, 20 and 200 tenants, from 10:00 and from 14:00 (peak at 11:00).
4. Applied: P32, S07 "Targets and misses", S08, check `readings`. `--gate` strict, `--gate-known` for the steps, `misses.json` judged line by line by S07's reviewer. Added: a listed miss that now meets its target also fails, so the list cannot go stale. Noise: 3 standard errors (medians 10 %).
5. Applied: S07 (units per look from the two patterns; `burst` in stage 4, in "all causes").
6. Applied: S07. Each cell by itself. 10,000 trials per cell is asked for where time allows, at least 3,334 (10,000 per rate and traffic), with the error printed: 42 cells of 10,000 are 420,000 trials, which by the planning run will probably not fit 60 s.
7. Applied: S07. Four means everywhere, 300 histories per cell, upper 95 % limit printed; how work is cut is listed in order, no condition may be cut.
8. Applied: P31, contract comments (S01), S06 rules, cases (S02), KSI 1 history (S07), caller list (S09).
9. Applied: contract comments (S01), S05, S09, cases for places 4 and 5 (S02).
10. Applied: comments of `full` (S01) and `stageMost` (S06), S09.
11. Applied: P20, S06 rule 4a, cases (S02).
12. Applied: P33, S06, cases for both (S02).
13. Applied: P29, S04, cases (S02), S09. The caller learns it from `choose` with the arm `new`.
14. Applied: P30, S03.
15. Applied: PLAN_NOTES "Order" and "S05 may be prepared early"; every other "beside" is gone.
16. Applied: S02.
17. Applied, with one addition: PLAN_NOTES "A wrong case". In `ab.mjs` a retry is a single attempt: a second BLOCKED or one red gate after it blocks the step and skips the rest of the track. So `retry` is used when the corrected cases leave the step's own checks green, else `replan` with a new id, which gives four attempts and one more correction. Builds never run on Fable.
18. Applied: `protect` of S04 to S07, gates of S04 and S05.
19. Applied: check `runners-red`.
20. Applied: `{ "$number": "-Infinity" }` (S02).
21. Applied: `tsconfig.test.json`, `@types/node` (S01).
22. Applied: S03 to S07.
23. Applied: S07 (`--record` runs the plants), S08, check `readings`. `pnpm check:licences` runs in S08's gate only.
24. Applied: `highestOfDays` in the `kernel` object (S07).
25. Applied: item 0 of S07's reviewer; check `src-changes`.
26. Applied: S02, S03, S06, S07.
27. Applied: S06.
28. Applied: check `tests <names>` makes one vitest run and fails when a named file is missing. S06 runs the whole package; S09 runs `--only check` and its own check.

By the orchestrator's decision not changed: S04 and S06 on Opus high, S03 with its Opus review; `why` gives the reason.

## Warnings of `ab.mjs validate`

- No step of kind `harden`: S06's review covers all of `src`, S07 attacks it with planted faults and histories of the reviewer's own.
- The last step is not `accept`: the spec's outline puts the documents last; S09 changes only documents.
- M2 has no `integrate` step: S06's gate runs the whole package and its review reads all of it.

## Tried

`tsi0-checks.mjs` fails on this tree, where nothing is built, as it should. `readings`, `docs`, `src-changes` and `exists` were also tried in a throw-away repository with made-up files, passing and failing. The passing side of `runners-red` and `tests` is seen first in S02 and S01. `exists` was added because `ab.mjs` protects nothing at all when one protected path does not exist.
