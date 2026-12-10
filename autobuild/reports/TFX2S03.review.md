# TFX2S03 review

No changes needed.

What I checked:

- **Reproduction on the old code.** I put back the base versions of `packages/formula/src/eval/{interpret,limits}.ts`, `src/types.ts` and `test/corpus-run.ts`, and moved `test/clock.test.ts` aside. Then I ran `node autobuild/steps/tfx2-proof.mjs proof corpus-old-review --runs 100 --load -- pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts`. It failed naturally at run 4: `limits.json: limits: steps below 10000 with list reads: the JSON copy of the plan gave value false, not error limit_time`. This is the cause the report names: a 10,000-step example runs against the default 50 ms wall-clock deadline and goes past it on only one of the two evaluations. Afterwards I restored the step's files; `git status` shows only `autobuild/state.json`, which belongs to the orchestrator.
- **The proof on the repaired code.** `proof corpus-review --load -- pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts` printed: `20 runs in a row passed under load (275 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 590 files, the 2 under proof left out)`.
- **Correctness of the seam.**
  - `Meter(deadlineMs, clock?)` reads `performance.now()` when no clock is given, with the same start, check points and `>=` comparison as before.
  - `evaluatePlan` passes `ctx.clock` to the meter only when it is a function.
  - `FORMULA_LIMITS` and `DEFAULT_CONTEXT.deadlineMs` are unchanged.
  - The only production code that builds an `EvalContext` is `packages/records/src/formula/row.ts`, and it never sets `clock`. A context made from JSON cannot carry a function, so the real clock is kept.
  - Plans stay data: the clock lives only in the context.
- **Who uses the controlled clock.** Only `runExample` passes the frozen clock. `contextOf`, `speed.test.ts`, `limits.test.ts` and `generated.test.ts` pass none, so they keep the real clock.
- **The deadline is still proven.**
  - With the frozen clock, the two deadline-0 corpus examples still stop at step 256 (0 - 0 >= 0), and 255 steps still finish.
  - In `clock.test.ts`, a clock past the deadline gives `limit_time` for the server deadline, the default deadline and the browser deadline. A clock before the deadline gives the value. It also checks how many times the clock is read and that `performance.now` is used when no clock is given.
  - No corpus example has a deadline other than 0 and the default, so the frozen clock hides no expectation.
- **Honest tests.** No assertion was weakened, and no sleep, retry, skip or longer limit was added. The `kept` and `loosen` guards agree.
- **Commands.**
  - `pnpm exec vitest run packages/formula/test/clock.test.ts`: 6 passed.
  - Guards: `owned`, `loosen`, `kept` and `report` for TFX2S03 all exit 0.
  - `FORMULA_KPI=1 pnpm test --silent=false packages/formula/test/speed.test.ts`: `KF4 97.4 ms` against the 250 ms target.
  - `pnpm verify`: exit 0 (579 files passed, 13 skipped; 22128 tests passed, 22 skipped; `verify: ok`).
- **Rule 14 and THIRD_PARTY.md.** Nothing was copied and no dependency was added.
- **Frozen contract files.** None changed.
