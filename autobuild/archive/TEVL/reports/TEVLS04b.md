STATUS: DONE

# TEVLS04b · Verdict, baseline comparison and compare command; KE2 test

## Done when

- `pnpm verify` exits 0
  - Ran in the background (it takes about 16 minutes here; a first foreground try was cut off by the
    shell's 10-minute limit). Output: `verify: pnpm test ok in 949.8 s` / `verify: ok in 950.0 s` / `exit=0`.
- `pnpm test packages/ai-evals/test/baseline.test.ts packages/ai-evals/test/verdict.test.ts` passes
  - Output: `Test Files  2 passed (2)` / `Tests  20 passed (20)`. KE2 in both directions: an equal run
    gives exit code 0, an overall drop (4.50 → 4.20, allowed 0.25) and a single-criterion drop
    (accuracy 4.50 → 4.00, allowed 0.4, overall holds at 4.45) give exit code 1 through `decideVerdict`.
    The CLI, run as `spawnSync(process.execPath, ['--import', 'tsx', 'packages/ai-evals/src/cli.ts', 'compare', run, base], { cwd: repoRoot, encoding: 'utf8' })`,
    exits with status 0, 1 (both drop cases) and 2 (missing baseline, missing run file, stand-in
    baseline, no arguments, bad flag). A stand-in baseline file is refused by `loadBaseline` (`BaselineError`).
    `verdict.test.ts` covers incomplete → 3 (and that it wins over failed), fatal, the stand-in notice
    ("no model judged these conversations") pass and fail, the missing-baseline note, failing
    scenario, compliance failure and regression → 1.
  - The whole package: `pnpm test packages/ai-evals` → `Test Files 15 passed (15)`, `Tests 168 passed (168)`.
- `pnpm ai-evals compare` with no arguments exits 2 with a usage line
  - Output: `compare needs a run file and a baseline file.` /
    `Usage: pnpm ai-evals compare <run.json> <baseline.json> [--max-overall-drop n] [--max-criterion-drop n]` /
    `ELIFECYCLE Command failed with exit code 2.` / `exit=2`.
- `THIRD_PARTY.md` has rows for `src/run/verdict.ts`, `src/run/baseline.ts` and the test
  - Three rows added after the `src/testing/rows.ts` row (source URL and branch, commit
    5e75fe36b576617e6b0c1c77781239d5c18196c1, licence "owner's own code", changes).
- `pnpm --filter @erp/ai-evals typecheck`: passes. `biome check` on the package: no errors.

## What was built

- `packages/ai-evals/src/run/verdict.ts`: `decideVerdict`, `Verdict`, `DecideVerdictInput` and `STAND_IN_NOTICE`.
- `packages/ai-evals/src/run/baseline.ts`: `baselineSchema(rubric)`, `baselineFrom`, `saveBaseline`,
  `loadBaseline`, `BaselineError`, `compareBaseline`, `Comparison`, `Regression` and `Baseline`.
- `packages/ai-evals/src/run/files.ts`: optional `verdict` and `comparison` in `RunFileOptions`,
  `RunFile` and the read schema. They are written only when given, so existing files and tests are unchanged.
- `packages/ai-evals/src/cli.ts`: the `compare` command. It exports `main(argv)` and runs only when it
  is the entry module. It imports only `node:fs/promises`, `node:path` and relative paths, so there
  is no `child_process` and no network.
- Root `package.json`: `"ai-evals": "tsx packages/ai-evals/src/cli.ts"`. Additive exports were added in `src/index.ts`.
- Tests: `packages/ai-evals/test/baseline.test.ts` (KE2) and `packages/ai-evals/test/verdict.test.ts`.

## Search and reuse

There was no rule-14 search, because this is platform-specific evaluation logic ported under rule 15
from the owner's repository (`packages/evals/src/run/{verdict,baseline,baseline.test}.ts`). The
step reuses the existing `summarizeRun`/`aggregateScenarios`, `readRunFile`/`writeRunFiles`,
`DEFAULT_THRESHOLDS` and `rowWith` instead of porting them. The DECISIONS line is recorded.

## Deviations

- `saveBaseline(file, baseline, rubric)` and `loadBaseline(file, rubric)` take the rubric, because the
  schema keys the scores by the rubric's criteria. As in the source, `loadBaseline` returns null for
  a missing file, and the CLI turns that into exit code 2. Recorded in DECISIONS.
- The CLI reads the criteria ids and the rubric version from the run file's `summary.criteria` and
  `rubricVersion`, because no rubric object exists at the command line. Its thresholds are
  `DEFAULT_THRESHOLDS` plus the flags. A stand-in run file is not compared (`baselineStatus: 'skipped'`, stand-in notice).
- The source's per-scenario drop (`maxScenarioDrop`) is not ported: `Thresholds` has no such field
  and the brief names only overall, criterion and newly failing.
- `compareBaseline` takes an optional `models` (the run's port labels) for the "different judge or
  customer" notes, and adds a rubric-version note when `rubric.version` is given. Drops are rounded
  to 1e-6 so float noise never crosses a tolerance.
- `decideVerdict` keeps `fatal` as an optional input. It is not one of the five fields the brief
  names, but the source has it and it adds nothing at its default.

## Skipped

- None. The step has no live check: the command reads files only.

## UI deferred

- None. The step builds no screen.
