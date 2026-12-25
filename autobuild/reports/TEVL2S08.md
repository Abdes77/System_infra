STATUS: BLOCKED

Every reading of the step is green. Only the plan's own verify check cannot end in time: `autobuild/plan.json` gives TEVL2S08's `pnpm verify` `timeout_s: 2400`, and the run took 3541 s with every test passing. The orchestrator has to replan the step (`autobuild/CHAIN_C.md`, differences 5 and 8); no limit is raised.

# TEVL2S08: acceptance run of the track

HEAD `8f7fd3408` at the time of the readings (merge base with `origin/main`: `25691b4a5`). All readings taken on 25 December 2026.

## Done when

1. **Full `pnpm verify`**, alone, detached, log `.tmp/tevl2-verify-TEVL2S08.log`: `exit 0 in 3541 s`;
   `Test Files 2667 passed | 34 skipped (2701)`, `Tests 115300 passed | 63 skipped (115363)`.
   No red test, so no file was run alone; KINB9 passed. This was the first full run on the merged main.

2. **`pnpm accept:run --only test:e2e,check:selftest --strict`**: exit 0 in 2268 s.
   `test:e2e` pass, 2246.7 s, 212 passed, 0 failed, 0 flaky, 0 skipped;
   `check:selftest` pass, 20.1 s, `selftest ok: 219 fixtures of 41 checks`
   (recorded in `docs/acceptance/suites.json`).

3. **KE3** `pnpm test packages/server/test/inbox-eval`: exit 0, **26 s** (under 60);
   `Test Files 7 passed`, `Tests 304 passed`, `Duration 21.05s`. All 45 scenarios ran (35 reply:
   34 in the reply run plus the emergency after hours in its own case; 10 lead), every rule check
   passed. The times the tests print (`inbox-eval.test.ts` run again with `--silent=false`, 15 passed,
   7.94 s): `KE3: 34 scenarios in 695 ms`, `leads: 10 scenarios in 366 ms`.

4. **KE4** `pnpm ai:eval:inbox --task inbox.reply|inbox.leads --stand-in-report --out .tmp/tevl2-report`:
   both exit 0 (7 s, 6 s). `HARNESS CHECK PASSED: 35 conversations of 35 scenarios` and
   `10 conversations of 10 scenarios`. Both `<date>-<task>.json` files have every field of T13C's shape
   (`EvalReport`: task, date, live, cases, repeat, results; row: model, modelId, effort, repeats, runs,
   qualityPct, safetyPct, tokensIn, tokensOut, costUsd, medianSeconds, p95Seconds). The fields that
   `EvalReport` has only for `intake.map` do not apply. `safetyPct` of `inbox.leads` is null.
   The reply run also lists 10 failed `model`-guarantee checks of scripts that misbehave on purpose
   (fallback replies, two handovers); they are not rule failures.
   **Live run: not verified without a key.** `pnpm ai:eval:inbox --live` exits 0 with
   `skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`.
   The plain `pnpm ai:eval:inbox --task ...` commands of the plan's checks exit 0; `docs/ai-eval` is untouched.

5. **KEB**: `git fetch -q --unshallow origin || true` (the clone is already complete; git says so and
   the command goes on). `M=25691b4a5`; `git log --first-parent --no-merges --name-only --format= $M..HEAD -- e2e`
   prints nothing; no uncommitted or untracked file under `e2e/`.

6. `node tools/checks/frozen.mjs --reviewed`: exit 0, `54 frozen files match the manifest and are reviewed`.
   `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, `0 recorded exceptions are reviewed`.
   `node tools/checks/findings.mjs --schema`: exit 0.

7. **No product code changed.** The command of item 5 with `-- packages apps templates tools` names only
   files under `packages/ai-evals/`, `packages/server/test/inbox-eval/`, `packages/server/package.json`
   and `tools/ai-eval/inbox.mjs`. So nothing of tenant isolation, sign-in or permissions changed, no
   independent review of that kind is owed, and K1 to K7 read as on `main` (not measured again).

8. **Reviews:** `autobuild/reports/TEVL2S{01,02,03a,03b,04a,04b,05,05b,06,07a,07b}.review.md` all exist
   and are not empty. The model is taken from `autobuild/plan.json` (review `opus`, high, for each) and
   `autobuild/state.json` (review `applied`); the review files do not name their model.

9. **Requirements**
   - Q37.115 (bot port): `packages/server/test/inbox-eval/bot.ts`, proven by `bot.test.ts`.
   - Q37.116 (fixtures, at least 30 scenarios): `packages/server/test/inbox-eval/fixtures/`, proven by `world.test.ts` and `scenarios.test.ts`.
   - Q37.117 (command): `tools/ai-eval/inbox.mjs` and `packages/server/test/inbox-eval/cli.ts`, proven by `cli.test.ts`.
   - Q37.118 (in CI): `packages/server/test/inbox-eval/inbox-eval.test.ts`, part of `pnpm test`.
   - Q37.119 (recorded): TEVL2S09.
   - Own-key repair: `packages/ai-evals/test/own-keys.test.ts`.

10. **Full verify against 1,000 s:** 3541 s, over (see FINDINGS).

`docs/KPI_LOG.md` has the rows KE3, KE4 and KEB of `TEVL2S08`
(`node tools/checks/kpi-log.mjs KE3|KE4|KEB`: ok). `pnpm check` after that edit: exit 0.

## FINDINGS

- The full `pnpm verify` took 3541 s here, against the 1,000 s mark.
- The verify check of TEVL2S08 in the plan has `timeout_s: 2400`, below those 3541 s. This is what
  blocks the step; it is not a red test.
- `test:e2e` took 2246.7 s of its suite limit of 2400 s (1960.8 s at the last reading), with 212 tests;
  a small growth or a slower container makes it time out.
- `origin/main` has moved past the merged `25691b4a5` (`6dac108cf` when read); merging is out of scope here.

## Deviations

- The report was written twice. The first one said `STATUS: DONE`. The orchestrator then told me that
  it had changed the plan while the step was open, that the gate put the plan files back, counted an
  attempt and removed the report, and that the plan can be changed properly only when the step stands
  as blocked. This second copy has the same readings from the same runs (nothing long was run again),
  with `STATUS: BLOCKED`. A copy is at `.tmp/TEVL2S08.report-copy.md`.
- KE3 has one extra run of `inbox-eval.test.ts` with `--silent=false`, because the default run hides
  the printed times.

## Skipped

- Live run (`pnpm ai:eval:inbox --live`): no key. The `docs/HUMAN_TODO.md` line for it is TEVL2S09's
  (Q37.119).

Verify: exit 0 in 3541 s
