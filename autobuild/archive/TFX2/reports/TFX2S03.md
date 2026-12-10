STATUS: DONE

# TFX2S03 · The formula corpus in the browser run: its wall-clock deadline made deterministic

## Per test

- Reproduced corpus-browser: natural
- Cause corpus-browser: the corpus examples with about 10,000 steps and no `ctx.deadlineMs` run under the default context's 50 ms wall-clock deadline, which `Meter.step` checks against `performance.now()` every 256 steps, so under load the first evaluation ran past 50 ms (`limit_time`) while the second, from the JSON copy, did not, and `runExample` reported the two as different.
- Product bug corpus-browser: no (the deadline is meant to depend on time in production; only the corpus asserted results that depended on how busy the machine was)
- Proof corpus-browser: corpus: 20 runs in a row passed under load (278 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 590 files, the 2 under proof left out): pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts (710 s; last run: Tests 1090 passed (1090))
- corpus-browser-other: no other case of the proven files failed under the proof.
- Generalises: yes (the same mechanism hits both 10,000-step examples, "limits: steps below 10000 with list reads" in limits.json, seen by TFX1S02, and "steps: function calls reading a list stay below 10000 steps" in steps.json, seen here; the repair covers every corpus example, in both `corpus-browser.test.ts` and `corpus.test.ts`, because both go through `runExample`)
- main: `git fetch origin main && git log --oneline HEAD..origin/main -- packages/formula` printed nothing; `main` did not change these files.

Reproduction on the old code (HEAD's `packages/formula`, before this step's change):
`node autobuild/steps/tfx2-proof.mjs proof corpus-old --runs 100 --load -- pnpm test packages/formula/test/corpus-browser.test.ts`
printed `corpus-old: FAILED: pnpm test packages/formula/test/corpus-browser.test.ts under load (164 runs in all, the last failed; 0 whole background runs of the vitest suite finished, 590 files, the 1 under proof left out): run 165: exit code 1` (`.tmp/tfx2-corpus-old.log`), with the failure (`.tmp/tfx2-corpus-old.out`):
`steps.json: steps: function calls reading a list stay below 10000 steps: the JSON copy of the plan gave value false, not error limit_time`.

## Repair

- `packages/formula/src/eval/limits.ts`: `Meter` takes an optional second argument `clock?: () => number`; without it, it reads `performance.now()` exactly as before (start and every check at step 256, 512, ...). Limits unchanged.
- `packages/formula/src/types.ts`: one added optional field `EvalContext.clock?: () => number` (in the context only; a `Plan` stays data). `FORMULA_LIMITS` unchanged.
- `packages/formula/src/eval/interpret.ts`: `evaluatePlan` passes `ctx.clock` to the meter when it is a function, otherwise nothing (real clock). `DEFAULT_CONTEXT.deadlineMs` stays 50.
- `packages/formula/test/corpus-run.ts`: only `runExample` passes a frozen clock (`() => 0`) to both evaluations; `contextOf` and the JSON-copy comparison are unchanged. With deadline 0 the check at step 256 still finds 0 >= 0 and stops (the two clock examples keep proving the check); no other example depends on time.
- New `packages/formula/test/clock.test.ts` (6 cases): a clock past the deadline gives `limit_time` (server and browser deadlines, named through `FORMULA_LIMITS`), one before it gives the value; deadline 0 finishes 255 steps and stops at step 256; the two long corpus examples are decided by the clock and not the machine; without a clock (or with a non-function) the real `performance.now()` is read; a plan stays JSON data.

## Done when

- `pnpm verify` exits 0: ran it (foreground in the background shell, waited): `Test Files 579 passed | 13 skipped (592)`, `Tests 22128 passed | 22 skipped (22150)`, `verify: ok`, exit 0.
- Failure shown on the old code: see "Reproduction" above (natural, run 165 under load).
- `node autobuild/steps/tfx2-proof.mjs proof corpus --load -- pnpm test packages/formula/test/corpus-browser.test.ts packages/formula/test/corpus.test.ts` printed `20 runs in a row passed under load` (line under Proof above; `.tmp/tfx2-corpus.log`). The code under proof has not changed since (attempt 2 changed no file of `packages/formula`).
- `pnpm exec vitest run packages/formula/test/clock.test.ts`: `Test Files 1 passed (1)`, `Tests 6 passed (6)`; it asserts `error: 'limit_time'` for a clock past the deadline and for deadline 0 at step 256.
- `FORMULA_KPI=1 pnpm test --silent=false packages/formula/test/speed.test.ts` (the `--silent=false` only so the `KF4` line is shown), three runs each:
  - before (HEAD's files put back temporarily, clock.test.ts moved aside): `KF4 147.2 ms`, `KF4 74.9 ms`, `KF4 95.7 ms`
  - after (this step's code): `KF4 72.9 ms`, `KF4 81.1 ms`, `KF4 71.8 ms`
  - the real clock and the 250 ms target are unchanged; `speed.test.ts` passes no clock.
- Guards: `node autobuild/steps/tfx2-proof.mjs owned TFX2S03` -> `owned: every changed file of TFX2S03 is within its paths (7 files)`; `loosen TFX2S03` -> `loosen: no added line waits a fixed time, waits longer, sets a limit, retries or skips (TFX2S03)`; `kept TFX2S03` -> `kept: every case, title, expect call and fact of ... is still there, no weak matcher added; 1 other changed test files keep their cases and expect calls`; all exit 0. `report TFX2S03` is run on this report.

## For TFX2S05

- Cause and repair (one sentence): the corpus asserted results of 10,000-step examples that ran under a 50 ms wall-clock deadline, so a busy machine turned the value into `limit_time` on one of the two evaluations `runExample` compares; the meter now reads time through an optional `EvalContext.clock` (default `performance.now()`, unchanged in production), and only the corpus runs pass a frozen clock, under which deadline 0 still stops at step 256 and no other deadline is reached.
- Line `docs/FORMULAS.md` should gain (limits / evaluation context): "`EvalContext.clock` (optional, tests only): the time source of the deadline check in milliseconds; omitted, the meter reads `performance.now()`. The corpus runs pass a frozen clock, so their results never depend on the machine's speed; `deadlineMs: 0` still stops at the check of step 256."
- `docs/ARCHITECTURE.md`: no line needed.
- `packages/formula/test/generated.test.ts` also meets `limit_time` on the wall clock (its `DEADLINE_MS`, 50 ms with `FORMULA_KPI=1`, and it counts `limit_time` as a difference); not changed here, named for the chain session.

Deviations:
- Attempt 1's `pnpm verify` failed twice at `packages/db/test/reserved-subdomains.test.ts` ("the guard of 0105 raises ...", 5 s timeout), unrelated to this step: it failed alone too, because the local test database `erp_test` held 42,068 tenants left by hours of load rounds (the prune closes, never deletes), and the 0105 guard's scan of `platform.tenants` with `platform.subdomain_reserved` took 3.7 s, run twice in the case. I recreated the local test database (`drop database erp_test with (force)`, then `pnpm db:setup`; the test global setup migrates it); the case then passed (38/38) and so did `pnpm verify`. Local only, no code or test changed. The pile will grow again with long load proofs; the chain session may want a note in `docs/RUNBOOK.md` (not this step's to write).
- The failing example under load was the steps.json one, not the limits.json one TFX1S02 saw; same cause, both covered.
- Rule 14: nothing generic was needed; no search made, no dependency added, nothing copied.

Skipped: none.
