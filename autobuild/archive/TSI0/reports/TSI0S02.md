STATUS: DONE

# TSI0S02 · Cases first

Case files, their reader `load.ts`, `shape.test.ts` and the nine runners stand in `packages/automations/test/cases`. 767 cases: definitions 78 (least 36), contents 126 (70), acts 64 (40), choose 143 (84), return 121 (48), next 117 (46), numbers 118 (60). No function under test was written anywhere, also not in the scratch folder. A scratch script held the cases as literals and printed the JSON; a calculator was used on written-out sums (the roots and products of `harm`, the t values), and those sums stand in `say`.

## Done when

- `node autobuild/steps/tsi0-checks.mjs tests cases/shape`: "Test Files 1 passed (1), Tests 29 passed (29), tsi0 tests ok".
- `node autobuild/steps/tsi0-checks.mjs runners-red`: "tsi0 runners-red ok". All ten files together: "9 failed | 1 passed (10)", with `not built: TSI0S03` to `S06`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 ("check ok: layout, pins, ... selftest"). Lint prints warnings for unused parameters in the unwritten bodies of `src`, as after S01.
- Which case covers which clause: below. The full `pnpm verify` was not run, as the brief says.

Rule differs: none beyond the plan decisions in `autobuild/PLAN_NOTES.md`. Two places to know about:
- S06 rule 4d keeps `too_few_figures` to cases; the spec does not say so. It cannot matter: tenants have no cap, so `full` is never true for them. next-095 therefore has `full: false`; no case has a tenant trial with `full: true`.
- The spec does not say what a staff limit without a value does when its fact is missing too. Chosen by plan P4: it does not refuse (the act case with clause "Plan P4" and no value; line in `docs/DECISIONS.md`).

Contract changed: none.

What the cases cannot show:
- The runners have only been seen red. Whether they turn green on right code shows from S03 on.
- JSON cannot hold a getter, a proxy, a circular object or a `BigInt`; `test/content.test.ts` of S03 has to cover those.
- The table cell "the watcher is silent" (5.4 row 5) is `choose`'s, so it is in choose.json, not in return.json.

## Coverage (numbers are the case ids, `choose-001` and so on)

### choose.json

- Q44.105 rule 2: 1-9
- Q44.105 rule 3: 10-12, 44, 55-56
- Q44.105 draw: takesPart: 13, 15
- 5.4 none is counted, plan P8: 14, 17, 29
- Q44.105 draw: freeze: 16
- Q44.105 draw: base: 18
- Q44.105 rule 1: 19, 114-120, 126
- Q44.105 draw: full: 20, 22
- Plan P8: 21
- Q44.105 draw: candidate in state trial: 23
- Q44.105 last clause: 24-26, 81-86, 88-92
- Q44.105 draw: limitsRev: 27-28, 30
- 5.4 table row 5: 31-34, 51-54
- Plan P8, P9: 35
- Plan P9: 36-39
- Plan P11: 40-41, 57
- Q44.105 all times: 42
- Q44.105 draw stage 4: takesPart: 43
- Q44.105 draw stage 4: freeze: 45-46
- Q44.105 draw stage 4: full: 47
- Q44.105 draw stage 4: limitsRev: 48
- Q44.105 draw stage 4: base: 49
- Q44.105 draw stage 4: watcher: 50
- Q44.105 rule 4: 58-60, 127-128
- Q44.105 rule 5: 61-67, 69-70, 72
- Q44.105 draw: code: 68, 71
- Plan P6: 73-75
- 5.5 the version in use changes, plan P5: 76-77
- Plan P5: 78, 80, 87, 129
- Plan P5 before rule 5: 79
- Q44.105 rule 5 before 6: 93, 100
- Q44.105 rule 6: 94-99, 105, 108, 112-113
- Q44.105 rule 6, plan P29: 101, 103, 107, 109
- Plan P29: 102, 104, 106, 110-111
- Q44.105 rules 1 and 5: 121-122
- Plan P10: 123-125
- Q44.105 rule 1 before 3: 130
- Q44.105 rule 1 before 5: 131
- Q44.105 rule 2 before 5: 132
- Q44.105 rule 3 before 5: 133
- Q44.105 rules 2 and 6: 134
- 5.5 tenants, Q44.107: 135-137, 141-142
- Plan P7: 138-140, 143

### return.json

- 5.4 table: 1-6
- 5.4 table row 1, on trial: 7-9, 11
- 5.4 table row 1, stage 4: 10
- Plan P17: 12-13, 63, 103-107
- 5.4 table row 1, later: 14-18
- Q44.109 the base never goes back: 19, 62
- 5.4 table row 2, failures: 20-36, 41-42
- Plan P15: 37-40
- 5.4 table row 2, later: 43
- 5.4 table row 2, most: 44-46
- 5.4 table row 2, quiet endings: 47-50
- Q44.109 order within failures: 51-53
- 5.4 table row 3, later: 54-55
- 5.4 table row 3, stage 4: 56-57
- 5.4 worst 10 minutes: 58-59
- 5.4 table row 3, on trial: 60-61
- 5.4 two bursts: 64-67, 70, 72
- Q44.109 elsewhere before the base: 68-69
- 5.4 two bursts, plan P1: 71
- 5.4 not one tenant alone, plan P1: 73-84
- 5.4 table row 4: 85-88, 90-91
- 5.4 worse over all stages: 89, 92-93
- 5.4 tenants as units: 94-97
- Q44.109 order: 98-102
- Plan P31: 108-116
- Q44.109 empty figures: 117-121

### next.json

- 5.5 table row 1: 1-7, 9-12
- 5.5 no figures, no growth: 8
- 5.2 limits not complete: 13, 25-27
- Plan P18: 14-15, 39
- Q44.110 fresh: 16-17, 19-20, 28, 41
- Plan P22: 18, 63
- 5.5 table row 2: 21-24
- 5.5 table row 3: 29, 31-34, 40
- 5.5 show staff first: 30, 45
- 5.5 no difference: 35
- Plan P20: 36-38
- Plan P19: 42-44, 62
- 5.6 freeze: 46-50
- Plan P21, no figure is worse: 51-55
- 5.5 no winner after 90 days: 56-61
- 5.5 a stage that can no longer get its figure: 64-73
- 5.5 table row 4: 74-79
- 5.5 stage 4 in which nothing is compared: 80-84
- 5.5 tenants, row 1: 85-88
- 5.5 tenants, row 2: 89-95
- 5.5 tenants, row 3: 96-100
- 5.5 tenants, row 4: 101-106
- 5.5 tenants as units: 150 days: 107-109
- Plan P33, no figure in nextStep: 110-114
- Q44.110 times: 115-117

## Existing code
No search: the cases are this product's own rules. No dependency added, nothing copied.

Deviations:
- `load.ts` knows two forms beside those of the brief: `{ "$repeat": ["a", 8000] }` for long texts, and `"from": "base"` for a content that is the base of its definition with changes (line in `docs/DECISIONS.md`).
- The text `unreadable` stands for a time nobody can read; the shape test allows it only in `state` and in `next.json`.
- `shape.test.ts` also checks that a version number stands for one row in a state, and tests the reader itself.

Skipped: none.
