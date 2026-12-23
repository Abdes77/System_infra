STATUS: DONE

Types of the rules, the reader of the cases, and 240 cases of the pace: `pace` 63, `pace-state` 33, `pace-sums` 31, `pace-verdict` 94, `pace-launch` 19.

Verify: exit 0 in 1476 s (1551 test files)

That is the second full run. The first ended red after 1,843 s with one failing test outside the track, see "Full runs" below.

## Done when

- **`cases.test.ts`: ids unique; exact members and types per function; smallest numbers; every function, row and answer occurs.**
  `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/cases.test.ts`: `Tests 18 passed (18)`, `tadp-checks tests: ok`.
  The shapes are strict zod objects, written out per function. For one case of each kind the test takes out, adds, misspells and retypes every member of every object, and expects each copy to be refused (for `splitLimits`: of its arguments; its answer is a record, whose names a separate test compares with the accounts).
  Each condition of the brief (numbers of Q41.1303, rows of Q41.1304, bases, kinds in flight) is a condition on the data of a case, not on its title, except one (the safety pause of a campaign the plan does not name: the data cannot say why it is paused).
- `node tools/verify.mjs --only typecheck`: `verify: ok in 62.6 s`; `--only lint`: `verify: ok in 5.7 s`; `--only check`: `verify: ok in 119.0 s`.
- `node autobuild/steps/tadp-checks.mjs scope`: ok; `free`: ok.
- `save TADPS02a`: the line `Verify:` above; the hashes in `TADPS02a.verify.json` equal the files as they are now.

`packages/server/tsconfig.json` covers `src` only, so `--only typecheck` does not see the tests. I ran `tsc` over `test/advertising` and `src/advertising` once with a temporary config (removed): no error.

## How the expected values were made

Every expected amount was worked out by hand from the spec; `why` has the arithmetic. A throw-away script outside the repository added up the instants and wrote the files. Afterwards I wrote a second throw-away script, functions of the spec's text, and compared: 238 cases, 0 differ. The two of `fullDaily` were not computed; they come from NOTES.md section 8. The second script has the same author as the cases, so it finds slips of arithmetic and not a misreading of the spec: the review should still work the cases out itself.

## Full runs

1. exit 1 after 1,843 s: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ... (d)" (3 deletions failed, expected 0). Alone right after: 40 of 40. Not touched by this track; `autobuild/FINDINGS.md`, TADP-F1.
2. exit 0 in 1,476 s, same code.

Rule 14: nothing generic to search for: types and cases of our own rules. Installed `zod` checks the shapes. No new package, no copied file.

## Deviations:

- None from "Interfaces". Where the spec left two readings, or none, I chose one; each is a line in `docs/DECISIONS.md` under "Final build, track TADP". Three of them bind TADPS05a and deserve the reviewer's eye:
  - PV-13, an undo of a large cut a month later: the plan says "neither passes, the later of the two instants", but both lie in the past. The case waits 48 hours from `now`, else the change would be asked again without a pause.
  - PM-24 and PM-25, 201 entries: "of two neighbours the higher goes" does not say which two, and it is unsafe where the entry before is higher still. The cases drop the oldest entry that is higher than the one before it. A list of cuts only has no such entry; no case covers that.
  - An unknown budget stands as 0 beside `known: false`.

## Open readings without a case

For TADPS05a; neither the spec nor the plan settles them:
- A **paused** campaign whose past end day is being moved: "counts like a start in flight" would count it, though it does not run afterwards.
- A safety pause still in flight: `settled` calls it off, though once applied it counts as held by safety.
- Whether what a capped raise leaves in a launch goes to the others. By the text it does not.

Provides:
- `packages/server/src/advertising/policies/types.ts`: section 1 of TADP-types.md (only line breaks differ): `Filter`, `PolicyRule`, `POLICY_KEYS`, `PolicyKey`, `RuleSet`, `RuleProblem`, `RulesInForce`, `SumEntry`.
- `packages/server/test/advertising/policies/cases/cases.ts` (no import of a test runner):
  - `cases(name)`: typed for `pace`, `pace-state`, `pace-sums`, `pace-verdict`, `pace-launch`, `rule-sets`, `attacks`; `cases<Case>(name)` for other files of the folder (the days of TADPS02b). A fresh copy per call; an unknown name throws.
  - `attackCase(id): AttackCase`; throws for an unknown id, and for every id until TADPS02c adds `attacks.json`.
  - `BaseCase`, `CaseItem`, `CasePace`, `PaceCase`, `PaceStateCase`, `PaceSumsCase`, `PaceVerdictCase`, `PaceLaunchCase`, `RuleSetCase` (with an optional `key` for `checkRule`), `AttackCase`, `CaseFiles`.
- `args` in `pace.json` and `pace-sums.json` is the list of arguments in their order. `pace-state.json` has `rows`, `pace-verdict.json` `question`, `pace-launch.json` `launch`.

Size: 847 lines (`types.ts` 59, `cases.ts` 183, `cases.test.ts` 605), above the aim of 770; the cases are not counted.

Skipped: none.
