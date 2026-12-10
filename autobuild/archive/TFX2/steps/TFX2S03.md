# TFX2S03 · The formula corpus in the browser run: its wall-clock deadline made deterministic

## Outcome

`packages/formula/test/corpus-browser.test.ts`, case "runs every example and each one passes"
(the formula corpus run in the vitest `browser` project, happy-dom), passes every time, because
its dependence on the wall clock is found and removed (QFX2.1): the failure was made to show on
the old code, the cause is named, and the file passes the proof under the load of the rest of the
whole vitest suite. Report key: `corpus-browser`. Any other case of the proven files that fails
under the proof is this step's too, with its own lines (key `corpus-browser-other`).

What is known (TFX1S02's first `pnpm verify`, `autobuild/archive/TFX1/reports/TFX1S02.md`):
"limits.json: ... gave value false, not error limit_time"; it passed alone and in the next full
run. The one example of `packages/formula/test/corpus/limits.json` whose value is `false` is
"limits: steps below 10000 with list reads": about 10,000 steps with no `ctx.deadlineMs`, so it
runs under the default context's 50 ms deadline (`DEFAULT_CONTEXT.deadlineMs`, `corpus-format.ts`
line 93). `Meter.step` (`packages/formula/src/eval/limits.ts` line 40) reads `performance.now()`
every 256 steps and stops with `limit_time` once 50 ms have passed. The runner (`corpus-run.ts`
line 207) evaluates each plan twice, the second time from its JSON copy, and fails when the two
differ: "the JSON copy of the plan gave value false, not error limit_time", i.e. the first
evaluation ran past 50 ms under load and the second did not.

**Lead, to confirm, not to assume:** the corpus asserts results that depend on how busy the
machine is. The two examples about the clock ("limits: 255 steps finish before the first clock
check", "limits: the clock check at step 256 stops at deadline 0") use deadline 0 and must keep
proving the clock check; no other example's result may depend on the clock.

**How.**

- **`main` first (read only).** `git fetch origin main`, then
  `git log --oneline HEAD..origin/main -- packages/formula`. If `main` changed these files, build
  on that change and say what it did; do not merge `main`.
- **The proof tool** (`autobuild/steps/tfx2-proof.mjs`, lines 1 to 45): under `--load` it runs
  until at least the given number of runs passed **and** the background suite finished a whole
  round, every run passing. One `--load` command at a time, in the background; stop yours before
  you report. Exploratory runs use names other than the gate's (`corpus`).
- **Reproduce on the old code, under load:**
  `node autobuild/steps/tfx2-proof.mjs proof corpus-old --runs 100 --load -- pnpm test packages/formula/test/corpus-browser.test.ts`.
  If that does not show it, show the cause with an aid that only strengthens the condition (CPU
  load beside the run, or the example alone in a loop until its first evaluation passes 50 ms),
  and remove the aid afterwards. If nothing shows it, write `Reproduced corpus-browser: no` and the
  `Not reproduced corpus-browser:` line, and leave the test as it is.
- **Repair the cause**, deterministically: a clock seam the meter reads through, which production
  never uses differently (it keeps `performance.now()` and the same limits). The controlled clock
  is used only by the corpus runs (`runExample`) or is opt-in per call; every other test, and
  `packages/formula/test/speed.test.ts` in particular, keeps the real clock. The deadline is
  still proven: the deadline-0 examples still stop at step 256, and a new top-level file
  **`packages/formula/test/clock.test.ts`** shows that a clock past the deadline gives
  `limit_time` and one before it gives the value (the plan's check runs it and looks for
  `limit_time`). The plan stays data (no function in a `Plan`); `docs/FORMULAS.md` stays true
  (a line it should gain goes in your report for TFX2S05).
- **Fixed** (the `kept` and `owned` guards refuse a change): `FORMULA_LIMITS` in
  `packages/formula/src/types.ts` (`stepsMax: 10000`, `deadlineServerMs: 50`,
  `deadlineBrowserMs: 20`, `checkEvery: 256`), `DEFAULT_CONTEXT.deadlineMs: 50`, every corpus file
  (`test/corpus/*.json`, `corpus-corrections.json`, `envs.json`), the comparison of the JSON copy
  in `corpus-run.ts`, the assertions of `corpus-browser.test.ts`, `speed.test.ts` and
  `limits.test.ts` (cases and `expect` calls only grow).
- **Not allowed** (`loosen` and `kept` refuse them): a longer deadline or limit (a larger
  `deadlineMs`, `Infinity`, a `timeout` option, a vitest setting), a sleep, a retry, `skip`,
  `todo`, an example left out or its expectation changed, a removed case, title or `expect`, an
  added weak matcher in the kept files. In tests, name a deadline other than 0 through
  `FORMULA_LIMITS`, not as a number (the guard refuses a literal).
- **The same runner** serves `packages/formula/test/corpus.test.ts`; the proof runs both files.
  `packages/formula/test/generated.test.ts` also meets `limit_time` on the wall clock: name it for
  the chain session (TFX2S05 lists it); it is not this step's to change.
- **A product bug** (a result that depends on the machine's speed where the design says it must
  not) is repaired with a test and named in the report.
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code is expected; add no
  dependency, and say so in the report.

## Read

- `packages/formula/test/corpus-browser.test.ts`; `packages/formula/test/corpus-run.ts` lines 180 to 230 and `contextOf`
- `packages/formula/test/corpus-format.ts` lines 55 to 95; `packages/formula/src/eval/limits.ts` lines 1 to 55
- `packages/formula/src/eval/interpret.ts` around line 503 (`new Meter`); `packages/formula/src/types.ts` lines 10 to 25 and 175 to 195 (`EvalContext`)
- `packages/formula/test/speed.test.ts`; `docs/FORMULAS.md`, the parts on limits and the evaluation context (search `deadline`)
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 45

## Owns

- `packages/formula/test/*.ts` (not the corpus data), `packages/formula/src/eval/**`,
  `packages/formula/src/types.ts` (an added optional field only; `FORMULA_LIMITS` unchanged)
- `docs/DECISIONS.md`: lines `- TFX2S03: …` at the very end, one per choice you made

## Do not change

- Config and environment files, `autobuild/steps/tfx2-proof.mjs`; the corpus data; every package
  but `packages/formula`; `tools/**`; frozen contract files; migrations; the shared documents
  (`docs/FORMULAS.md` included).

## Interfaces

- Consumes and keeps: `evaluatePlan(plan, ctx)`, `EvalContext`, `Meter`, `FORMULA_LIMITS`,
  `runExample(example)`; existing callers compile and behave as before.
- Provides: for TFX2S05, in your report, one sentence on the cause and the repair, and any line
  `docs/FORMULAS.md` or `docs/ARCHITECTURE.md` should gain.

## Done when

- `pnpm verify` exits 0.
- The failure shown on the old code, or not reproduced (100 runs, an aid) and the test unchanged;
  for `forced`, the same aid on the repaired code gives a passing run.
- `node autobuild/steps/tfx2-proof.mjs proof corpus --load -- pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts`
  prints `20 runs in a row passed under load`.
- `pnpm exec vitest run packages/formula/test/clock.test.ts` passes and covers `limit_time`.
- `FORMULA_KPI=1 pnpm test packages/formula/test/speed.test.ts`, run before and after your change,
  gives its timing in the report (the real clock is unchanged).
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S03 && … loosen TFX2S03 && … kept TFX2S03 && … report TFX2S03` exits 0.
- `autobuild/reports/TFX2S03.md` has lines that start (a `- ` bullet allowed):
  `Reproduced corpus-browser: natural|forced|no`, `Cause corpus-browser: <one sentence>`
  (reproduced), `Product bug corpus-browser: yes, <what>|no`, `Proof corpus-browser: <the proof's
  summary line>`, `Not reproduced corpus-browser: <command with --runs 100 --load>, <what it
  printed>` (no), `Aid corpus-browser: …` and `Aid on repaired corpus-browser: … passed` (forced);
  plus `Generalises: yes|no` and what `main` did.

## For the reviewer

You did not see this work. List the step's files with `git diff --name-status <base> HEAD` (the
base is the parent of the commit `TFX2S03: …`); put each modified file's old version back
(`git show <base>:<file> > <file>`) and move each added file out; run the reproduction the report
gives (for `forced`, with its aid) and confirm it fails as reported; restore everything; for
`forced` run the aid on the repaired code; run the proof once more. Confirm that the deadline is
still proven (deadline 0 stops at step 256; a clock past the deadline stops), that only the corpus
runs (or an explicit opt-in) use the controlled clock, and that production and `speed.test.ts`
still read the real clock with the same limits.

## Out of scope

- The tests of TFX2S01 and TFX2S02; `generated.test.ts` (report it); any other flaky test.
