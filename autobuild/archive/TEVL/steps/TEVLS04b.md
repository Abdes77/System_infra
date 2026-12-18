# TEVLS04b · Verdict, baseline comparison and compare command; KE2 test

## Outcome

A run comes to one verdict with an exit code, and a saved live run is a baseline: a later run
equal to it passes (exit 0), one whose score falls beyond the tolerances fails with exit code 1
(KE2), and the same holds from the command line with `pnpm ai-evals compare`.

Port, source → target (`SRC` = `packages/evals/src` of the port source; targets under
`packages/ai-evals/`):

- `SRC/run/verdict.ts` → `src/run/verdict.ts`: `decideVerdict({ mode, summary, scenarios,
  comparison, baselineStatus })` → `Verdict { ok, exitCode: 0 | 1 | 3, headline, reasons, notes }`;
  drop the database write count and the fallback-model notes; keep the stand-in notice ("no model
  judged these conversations").
- `SRC/run/baseline.ts` → `src/run/baseline.ts`: `baselineSchema(rubric)` (zod, scores keyed by the
  rubric's criteria, `mode: 'live'` only), `baselineFrom({ result, rubric, now })` (live and complete
  runs only), `saveBaseline`, `loadBaseline` (`BaselineError` on a stand-in or malformed file),
  `compareBaseline({ baseline, scenarios, rubric, thresholds })` (design part 37 section 10 name)
  with `maxOverallDrop`, `maxCriterionDrop` and newly failing scenarios, means over the common
  scenarios only (as SRC).
- `src/run/files.ts` (TEVLS04): add optional `verdict` and `comparison` to `writeRunFiles` and to the
  file schema of `readRunFile` (additive; existing tests unchanged).
- `src/cli.ts` (new, small): `compare <run.json> <baseline.json> [--max-overall-drop n]
  [--max-criterion-drop n]` reads a run file (`readRunFile`) and a baseline (`loadBaseline`), prints
  the verdict and exits with its code; 2 for a usage or file error. Root `package.json` script
  `"ai-evals": "tsx packages/ai-evals/src/cli.ts"`. No other command, no network, no
  `child_process` in `src`.
- Tests: `SRC/run/baseline.test.ts` → `test/baseline.test.ts` (KE2): an equal run passes with exit
  code 0; a run whose overall, and one whose single criterion, falls beyond tolerance gets exit
  code 1 from `decideVerdict`; a stand-in baseline file is refused; and the CLI, run exactly as
  `spawnSync(process.execPath, ['--import', 'tsx', 'packages/ai-evals/src/cli.ts', 'compare', run,
  base], { cwd: repoRoot, encoding: 'utf8' })` with `repoRoot` the repository root, exits with status
  0, 1 and 2 (missing file) for the three cases. Rows come from `rowWith` (`src/testing/rows.ts`).
  `test/verdict.test.ts`: the verdict cases of SRC that remain (incomplete → 3, stand-in notice).

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes).

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/run/{rows,runner,summary,files}.ts`, `src/grade/types.ts`, `src/testing/rows.ts`
- `SRC/run/verdict.ts`, `SRC/run/baseline.ts`, `SRC/run/baseline.test.ts`

## Owns

- `packages/ai-evals/src/run/{verdict,baseline}.ts`, additions to `src/run/files.ts`, `src/cli.ts`,
  `packages/ai-evals/test/{baseline,verdict}.test.ts`; the `ai-evals` script in root `package.json`;
  additive exports; `THIRD_PARTY.md` rows

## Do not change

- `src/run/runner.ts`, `test/suite.test.ts` (KE1), `packages/ai-evals/src/ports.ts`,
  `packages/server/**`, `vitest.config.ts`, frozen contract files, `e2e/**`.

## Interfaces

- Provides `decideVerdict`, `Verdict`, `Comparison`, `compareBaseline`, `baselineFrom`,
  `saveBaseline`, `loadBaseline` and `pnpm ai-evals compare` to TEVLS04c and TEVL2.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the two test files; run
`pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/baseline.test.ts packages/ai-evals/test/verdict.test.ts` passes
  (KE2 in both directions, through `decideVerdict` and the CLI with statuses 0, 1, 2)
- `pnpm ai-evals compare` with no arguments exits 2 with a usage line
- `THIRD_PARTY.md` has rows for `src/run/verdict.ts`, `src/run/baseline.ts` and the test

## Out of scope

- Reports (TEVLS04c); writing a baseline in CI (a person does that from a live run, TEVL2). This
  step does not touch tenant isolation, sign-in or permissions.
