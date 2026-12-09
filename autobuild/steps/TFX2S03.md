# TFX2S03 · The formula corpus in the browser run: its wall-clock deadline made deterministic

## Outcome

`packages/formula/test/corpus-browser.test.ts`, case "runs every example and each one passes"
(the formula corpus run in the vitest `browser` project, happy-dom), passes every time, because
its dependence on the wall clock is found and removed (QFX2.1): the failure was made to show on
the old code, the cause is named, and the file passes 20 runs in a row while the rest of the whole
vitest suite runs beside it. Report key: `corpus-browser`.

What is known (TFX1S02's first `pnpm verify`, 9 December 2026,
`autobuild/archive/TFX1/reports/TFX1S02.md`): "limits.json: ... gave value false, not error
limit_time"; it passed alone and in the next full run. The one example of
`packages/formula/test/corpus/limits.json` whose value is `false` is "limits: steps below 10000
with list reads": about 10,000 evaluation steps with no `ctx.deadlineMs`, so it runs under the
default context's 50 ms deadline (`DEFAULT_CONTEXT.deadlineMs`, `corpus-format.ts` line 93).
`Meter.step` (`packages/formula/src/eval/limits.ts` line 40) reads `performance.now()` every 256
steps and stops with `limit_time` once 50 ms have passed. The runner (`corpus-run.ts` line 207)
evaluates each plan twice, the second time from its JSON copy, and fails when the two differ: the
message reads as "the JSON copy of the plan gave value false, not error limit_time", i.e. the
first evaluation ran past 50 ms under load and the second did not.

**Lead, to confirm, not to assume:** the corpus asserts results that depend on how busy the
machine is. The two examples that are about the clock ("limits: 255 steps finish before the
first clock check", "limits: the clock check at step 256 stops at deadline 0") use deadline 0 and
must keep proving the clock check; every other example's result must not depend on the clock.

**How.**

- **`main` first (read only).** `git fetch origin main`, then
  `git log --oneline HEAD..origin/main -- packages/formula`. If `main` changed these files, build
  on that change and say what it did; do not merge `main`.
- **Reproduce on the old code, under load:**
  `node autobuild/steps/tfx2-proof.mjs proof corpus-old --runs 100 --load -- pnpm test packages/formula/test/corpus-browser.test.ts`.
  If 100 runs do not show it, show the cause with an aid that only strengthens the condition (CPU
  load beside the run, or the example alone in a loop until its first evaluation passes 50 ms) and
  remove the aid afterwards. If nothing shows it, write `Reproduced corpus-browser: no` and the
  `Not reproduced corpus-browser:` line, and leave the test as it is.
- **Repair the cause**, deterministically: for example, the evaluator's meter reads its clock
  through a seam of the evaluation context (production keeps `performance.now()`; the corpus
  runner gives a clock that a test controls), so each example's result is the same on any machine,
  while the deadline itself is still proven: the deadline-0 examples still stop at step 256, and a
  new case (in a new test file, or added cases of `limits.test.ts`) shows that a clock past the
  deadline gives `limit_time` and one before it does not. The design is yours; the plan stays data
  (no function in a `Plan`), and `docs/FORMULAS.md` stays true.
- **Fixed** (the `kept` and `owned` guards refuse a change): `FORMULA_LIMITS` in
  `packages/formula/src/types.ts` (`stepsMax: 10000`, `deadlineServerMs: 50`,
  `deadlineBrowserMs: 20`, `checkEvery: 256`), `DEFAULT_CONTEXT.deadlineMs: 50`, every corpus file
  (`test/corpus/*.json`, `corpus-corrections.json`, `envs.json`), the comparison of the JSON copy
  in `corpus-run.ts`, and the three assertions of `corpus-browser.test.ts`.
- **Not allowed** (`loosen` and `kept` refuse them): a longer deadline or limit (a larger
  `deadlineMs`, `Infinity`, a `timeout` option, a vitest setting), a sleep, a retry, `skip`,
  `todo`, an example left out or its expectation changed, a removed case, title or `expect`, an
  added weak matcher in the kept files. In tests, name a deadline other than 0 through
  `FORMULA_LIMITS`, not as a number (the guard refuses a literal).
- **The same runner** serves `packages/formula/test/corpus.test.ts` (the other run of the same
  examples); the proof runs both files. `packages/formula/test/generated.test.ts` also meets
  `limit_time` on the wall clock: name it for the chain session if you see it fail; it is not this
  step's to change unless your seam covers it without touching the file.
- **A product bug** (for example, a formula whose result depends on the machine's speed where
  the design says it must not) is repaired with a test and named in the report.
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code is expected; add no
  dependency, and say so in the report.

## Read

- `packages/formula/test/corpus-browser.test.ts`; `packages/formula/test/corpus-run.ts` lines 180 to 230 and `contextOf`
- `packages/formula/test/corpus-format.ts` lines 55 to 95; `packages/formula/src/eval/limits.ts` lines 1 to 55
- `packages/formula/src/eval/interpret.ts` around line 503 (`new Meter`); `packages/formula/src/types.ts` lines 10 to 25 and 175 to 195 (`EvalContext`)
- `docs/FORMULAS.md`, the sections on limits and the evaluation context (search `deadline`)
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 30 (how the proofs and guards work)

## Owns

- `packages/formula/test/*.ts` (not the corpus data), `packages/formula/src/eval/**`,
  `packages/formula/src/types.ts` (an added optional field only; `FORMULA_LIMITS` unchanged)
- `docs/DECISIONS.md`: lines `- TFX2S03: …` at the very end, one per choice you made

## Do not change

- Config and environment files, `autobuild/steps/tfx2-proof.mjs`; the corpus data; every package
  but `packages/formula`; `tools/**`; frozen contract files; migrations; the shared documents
  (`docs/FORMULAS.md` included: if your seam needs a line there, write it in your report for
  TFX2S05).

## Interfaces

- Consumes and keeps: `evaluatePlan(plan, ctx)`, `EvalContext`, `Meter`, `FORMULA_LIMITS`,
  `runExample(example)`; existing callers compile and behave as before.
- Provides: for TFX2S05, in your report, one sentence on the cause and the repair, and any line
  `docs/FORMULAS.md` or `docs/ARCHITECTURE.md` should gain.

## Done when

- `pnpm verify` exits 0.
- The failure shown on the old code (command, runs, failures, message), or not reproduced in 100
  runs under load and the test left unchanged.
- `node autobuild/steps/tfx2-proof.mjs proof corpus --load -- pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts`
  prints `20 runs in a row passed under load`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S03 && … loosen TFX2S03 && … kept TFX2S03 && … report TFX2S03` exits 0.
- A test shows the clock seam: past the deadline `limit_time`, before it the value.
- `autobuild/reports/TFX2S03.md` has lines that start exactly so:
  `Reproduced corpus-browser: natural|forced|no`, `Cause corpus-browser: <one sentence>` (when
  reproduced), `Product bug corpus-browser: yes, <what>|no`, `Proof corpus-browser: <the proof's
  summary line>`, `Not reproduced corpus-browser: <command with --runs 100 --load>, <what it
  printed>` (when `no`); plus `Generalises: yes|no` and what `main` did.

## For the reviewer

You did not see this work. Put the old version of each changed file back
(`git show <step base>:<file> > <file>`; the base is the parent of the commit `TFX2S03: …`), run
the reproduction the report gives and confirm it fails as the report says; restore the step's
version; run the 20-run proof once more. Confirm that the deadline is still proven (deadline 0
stops at step 256; a clock past the deadline stops) and that production still reads the real
clock with the same limits.

## Out of scope

- The tests of TFX2S01 and TFX2S02; `generated.test.ts` (report it); any other flaky test.
