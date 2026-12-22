VERDICT: PASS

Note (seventh merge of main, 18 December 2026): TINB3's finding, F-34 since the third merge of main, is renumbered F-34 -> F-36, because track TKNW took F-34 and F-35 on main and F-36 is the next free id (docs/DECISIONS.md, "TINB3 seventh merge of main"). Where this review means TINB3's finding it now names it F-36.

# Review of the TINB3 merge of main (d38d4c63)

Independent review (docs/REQUIREMENTS.md section 12). I did not see the work. Scope: how d38d4c63 resolved the two sides (`git show --remerge-diff d38d4c63`, `git diff d38d4c63^2 d38d4c63`, the four "TINB3 merge of main" lines at the end of `docs/DECISIONS.md`).

## Frozen contract files changed

- `packages/api-contract/test/contract.test.ts`, case "feature keys": the title and the expected list now hold every key of both sides. Main's keys `records.formulas`, `offline.use`, `views.core` and `settings.module` keep main's order, and TINB3's `inbox.ai.reply` comes last. `FEATURES` in `packages/config/src/features.ts` moves `inbox.ai.reply` to the end to match. No key was dropped. Nothing uses the order of `FEATURES` as an index; I grepped for `FEATURES[`, `indexOf` and `findIndex`. `inbox.ai.reply` is in no plan or default, so it starts off. The record line is in docs/DECISIONS.md. `node tools/checks/frozen.mjs --reviewed` exits 0.
- No file under `docs/contracts/**` changed.

## Findings

None are MUST.

- **Tenant tables: correct.**
  - `inbox_ai_turns` (TINB3, migration 3621, `tenant_fn.protect` at line 41) and `module_settings` (TSET, 3790) are both in `schema/tenant.ts`, `tenant-rows.ts` and `client-role.extras.json`.
  - In `TENANT_TABLES`, `inbox_ai_turns` is `keep` (model calls already made, like `inbox_messages`) and `module_settings` is `restore` (tenant configuration). That matches part-38 2.4.
  - The counts in `tenant-tables.test.ts` match the manifest: 43 restore, 25 keep, 2 counters, 2 transient, 1 guard.
  - No tenant migration number is used twice.
  - Neither side lost a line in the db files (`git diff ^1` and `git diff ^2` show additions only, apart from one comment line the branch had changed before the merge).
- **`packages/server/src/adapters/model.ts`: nothing lost.**
  - Main's side is all there: `askModel` with `output` (`Output.object`), `maxOutputTokens`, `signal`, `object` and `usage`, `model`, and the mock's split of input and output tokens.
  - TINB3's side is all there: `anthropicModel`, `runModelSteps` with `stepCountIs`, the stand-in `MockLanguageModelV4`, `modelHooks` and `stepsModelReady`.
  - `liveTurn` uses the shared `anthropicModel` and still returns main's `usage` and `model`.
  - The tests of both sides pass, including `packages/server/test/ai`, `packages/ai-evals` and `packages/server/test/inbox/ai`.
- **`billing-stage/matrix.test.ts`: correct.** The reads list has `inbox.ai.settings.get` plus all of main's reads (`records.computed`, `formulas.*`, `offline.*`, `settings.module.get`).
- **KINB9 `maxPasses: 500` does not loosen the test.**
  - `maxPasses` only sets when `runJobsUntilIdle` gives up and throws (`packages/jobs/src/testing.ts`). It is not an assertion.
  - Every KINB9 assertion is unchanged: the `again`/`done` outcomes, 0 missing, 0 double, one sample per conversation, and p95 at most 8 s.
  - I measured it with temporary logging in the test, and restored the file byte for byte afterwards:
    - Batch 1 runs 126 jobs (50 `workflows.trigger`, 50 `formula.recompute`).
    - Batch 2 runs 324 jobs (130 `workflows.trigger`, 130 `formula.recompute`).
    - Every outcome is `done`, apart from the reply job's debounce `again`. Nothing failed, and nothing was retried in a loop.
  - With `maxPasses` 200 the test fails even on an idle machine ("still busy after 200 passes"). The cause is the number of main's record-event jobs, not a product loop, and the queue drains well before 500 passes.
  - A slower drain can only raise the measured latency, so the 8 s target is not eased. The p95 is 6.8–6.9 s.
  - 500 matches the workflow suites.
- **Finding renumbering: consistent.**
  - Main's F-29 and F-30 (TSET) and F-31 (TEVL) are unchanged, and TINB3's finding is now F-36. (Renumbered F-32 -> F-35 at the second merge of main, because TOAU took F-32 and F-33 and F-34 were reserved for TKNW; docs/DECISIONS.md, "TINB3 second merge of main (findings)". Renumbered again F-35 -> F-34 at the third merge of main, because TSCH took F-33 on main and F-34 was the next free id; docs/DECISIONS.md, "TINB3 third merge of main (findings)". Renumbered F-34 -> F-36 at the seventh merge of main, because TKNW took F-34 and F-35 on main; docs/DECISIONS.md, "TINB3 seventh merge of main".)
  - These all agree: `findings.json`, `findings.lock.json`, the BUILD_REPORT table and TINB3 section, the ARCHITECTURE TINB3 section, `commit.ts` and `takeover.test.ts`.
  - No F-29 that refers to TINB3 is left.
  - `findings.mjs --report` and `--schema` pass.
- **Conflicted files: nothing of either side dropped.**
  - THIRD_PARTY, FABLE_OWED, UI_DEFERRED, HOWTO, KPI_LOG, RUNBOOK and THREAT_MODEL: the resolution only removed conflict markers and kept both sides' rows. FABLE_OWED also re-points TINB3's plan-review row to `autobuild/archive/TINB3/PLAN_REVIEW.md`, which exists.
  - `kpi.json` and `docs/acceptance/suites.json` take main's readings. They are measurement records, and TINB3's readings stay in BUILD_REPORT.
  - Every file either side added since the merge base is in the merge, except one: TINB3's archive copy of another track's `T08EMC.review.md`. Identical copies (same blob) are in the T07D, T21B and TS9M archives.
  - Directory-rename detection had moved main's four new `autobuild/reports/T07D*.review.md` into TINB3's archive. The resolution put them back where main has them, and nothing else was placed into `autobuild/archive/TINB3`.
- **SHOULD (not fixed here):** after the merge, main's record-event jobs run on every inbox record write. Verify time rises to about 1,040 s on a 4-CPU container. `autobuild/FINDINGS.md` already records this, along with a flaky TSET `resolver.test.ts`. I did not write those FINDINGS lines; they appeared in the working tree during my run. Both are outside this merge's scope.
- **SHOULD (cosmetic, not changed):** the F-36 test (renumbered from F-32 to F-35 at the second merge of main, from F-35 to F-34 at the third and from F-34 to F-36 at the seventh) in `takeover.test.ts` still builds its test ids with the prefix `unique('f29-')`. It is only a string prefix and has no effect.

## What I changed

Nothing in code, tests or docs. Running `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` updated `autobuild/kpi.json` (the KPI measurement).

## Commands run

- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: deleted 1621, failed 0.
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/inbox-ai-tables.test.ts packages/api-contract packages/server/test/billing-stage packages/server/test/inbox/ai`: 26 files, 468 tests passed.
- `pnpm test packages/db/test` plus the isolation tests (`client-role`, `tables`, `tenant-restore`, `inbox`) and `packages/server-admin/test/restore` and `export-delete`: 92 files, 2946 tests passed.
- `vitest run packages/server/test/ai packages/ai-evals packages/server/test/procedures/inbox-ai.test.ts packages/server/test/inbox packages/server/test/settings-module packages/server/test/isolation/settings-module.test.ts packages/server/test/workflows/triggers.test.ts`: 60 files, 841 tests passed.
- `INBOX_KPI=1 vitest run packages/server/test/inbox/ai/kpi.test.ts`: passed. "KINB9 p95 6884 ms (200 conversations; missing 0, double 0)".
- KINB9 at 20 conversations with temporary job logging: passed at 500, p95 6827–6896 ms. It fails at `maxPasses` 200 and at 60. The file was restored and `git diff` on it is empty.
- `pnpm kpi:k1 --gate`: exit 0. 0 leaks; 1684 cases; tables 73 of 73, procedures 155 of 155, jobs 36 of 36.
- `pnpm kpi:k2 --gate`: exit 0. 100% (12549 of 12549).
- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed".
- `node tools/checks/findings.mjs --report`: ok. `--schema`: exit 0.
- `pnpm typecheck`: 28 of 28 successful.
- `biome check` on the conflicted code and JSON files: clean.
