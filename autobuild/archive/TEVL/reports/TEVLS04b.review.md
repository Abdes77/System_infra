# Review of TEVLS04b · Verdict, baseline comparison and compare command; KE2 test

## Problems found

1. **`compareBaseline` read inherited properties as baseline scenarios (minor, correctness).**
   `baseline.scenarios[scenario.scenarioId] !== undefined` was the test for "this scenario is in
   the baseline". A scenario id such as `constructor` or `toString` finds `Object.prototype`'s
   function. The scenario was then counted in `compared`, and it was left out of the note "N
   scenarios of this run are not in the baseline". A baseline file with a `__proto__` key in
   `scenarios` could also make every id look present. Scenario ids are not checked anywhere in
   the package, so the caller decides them.
   - Fix: `packages/ai-evals/src/run/baseline.ts` now looks scenarios up through a `savedOf` helper
     that checks own keys only (`Object.hasOwn`). The helper is used in all three places
     (common set, pairing, newly failing).
   - Test: `packages/ai-evals/test/baseline.test.ts`, "does not take a scenario id that names a
     property of every object for a baseline scenario". It fails on the step's code (compared 3,
     no note) and passes with the fix.

2. **Noted, not changed (outside this step):** `group()` in `packages/ai-evals/src/run/summary.ts`
   (TEVLS04) has the same kind of problem. A suite, persona or profile named `constructor` throws
   `(groups[name] ?? []) is not iterable` in `summarizeRun`. That code belongs to TEVLS04 and is
   not a file this step owns, so it is left for a later step: use `Object.create(null)` or
   `Object.hasOwn` there.

## What I checked and found right

- The port matches `SRC/run/verdict.ts` and `SRC/run/baseline.ts`, with only the brief's changes:
  - dropped: the database write count, the fallback-model notes and `maxScenarioDrop` (the last is
    recorded in DECISIONS)
  - kept: the stand-in notice, means over common scenarios only, the 0/1/3 exit codes, and
    incomplete winning over failed
  - `loadBaseline` refuses a file whose mode is not `live`, a malformed file and a file that is
    not JSON, each with a `BaselineError`
  - `baselineFrom` refuses a stand-in or incomplete run
- The CLI:
  - Usage errors, unknown options, bad numbers, missing files and schema errors all exit 2.
  - Run as `pnpm ai-evals` with no arguments, it printed the usage line and exited 2. Run as
    `pnpm ai-evals compare a b`, it printed "No such file" and exited 2.
  - `src` has no `child_process` and no network.
- `files.ts`: `verdict` and `comparison` are optional additions. The existing tests are unchanged.
- The tests are honest. KE2 is proven in both directions through `decideVerdict`, and through the
  CLI run exactly as the brief says (statuses 0, 1, 2). `rowWith` is used. Nothing is mocked away.
- `THIRD_PARTY.md` has rows for `verdict.ts`, `baseline.ts` and `test/baseline.test.ts`. The
  source has no copyright notice to keep, and nothing is copied from a forbidden project.
- Nothing is duplicated: summary, files, thresholds and `rowWith` are reused. No frozen contract
  file was changed, and no "Do not change" path was touched.

## Commands run

- `pnpm --filter @erp/ai-evals typecheck`: passes.
- `pnpm test packages/ai-evals/test/baseline.test.ts packages/ai-evals/test/verdict.test.ts`:
  2 files passed, 21 tests passed.
- `pnpm verify`, run in the background: `verify: ok in 831.2 s`, exit 0.
