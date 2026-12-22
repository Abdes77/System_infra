VERDICT: PASS

Independent review of the seventh merge of `main` into `claude/final-build-tinb3` (commit 0c6ff32f, main brought track TKNW). Required by docs/REQUIREMENTS.md section 12 because the merge touches the shared model adapter, the tenant-table tests and the feature-key contract test.

## Findings

1. SHOULD (fixed), `docs/THREAT_MODEL.md`. Resolving the conflict kept the branch's whole hunk. That undid main's edit of the row "Print templates and made files (part 10)": main had removed the note "(isolation cases 1 to 11 in `print.test.ts`)" from its mitigation column. This was the only line either side added that the merge dropped without saying so; I checked every line both sides added in all 25 files that both sides changed. Fix: the print row is now main's, byte for byte. The branch's repaired T10B row stays, and so does the removed blank line that split the table. `findings.mjs --schema` still exits 0. I added a record line at the end of `docs/DECISIONS.md`. This is a documentation fix only, so there is no code test.

No MUST findings.

## What was checked

- **Model adapter** (`packages/server/src/adapters/model.ts`):
  - Compared with main, the only changes are TINB3's additions: `anthropicModel`, `runModelSteps`, `modelHooks`, `stepsModelReady`, the stand-in, and the `CallBounds` type that `callSignal` now takes (a `Pick` of `AskModelInput`, which behaves the same).
  - `askModel`/`liveTurn` keep every bound main added: `toolChoice`, `outputCap` with `MAX_OUTPUT_TOKENS_CAP` 16,000, `callSignal`, `maxRetries`. `liveTurn` only uses `anthropicModel(key)` in place of the inline `createAnthropic`.
  - `runModelSteps` now calls `outputCap(input.maxOutputTokens)`, `callSignal(input)` and `maxRetries`. Its only caller, `inboxModelTurn` (`packages/server/src/inbox/ai/model.ts`), passes neither `maxOutputTokens` nor a timeout, so it still sends 1024 tokens and only the run's `abortSignal`.
  - No tool or data reach changed. `askModel` still declares tools without `execute`. `runModelSteps` only runs the `ToolSet` its caller gives it.
  - The new test "the bounds runModelSteps shares with askModel" is real. It checks the `maxOutputTokens` the mock model actually received (1024, 16,000, 77), and that a 20 ms timeout with `maxRetries: 0` aborts after exactly one call with an aborted signal.
- **Tenant tables:**
  - `TENANT_TABLES` holds TKNW's `knowledge_sources`, `knowledge_items` and `knowledge_crawl_pages` as `restore`, and TINB3's `inbox_ai_turns` as `keep`.
  - The test's 48 restore and 28 keep match. Both sides' tables are present in `client-role.extras.json` and `tenant-rows.ts`.
  - The migrations do not collide (TINB3 3620/3621, TKNW 3700 to 3702).
  - K1 covers 81 of 81 tenant tables.
- **Feature keys:** `features.ts` and `contract.test.ts` (title and expected list) have all of main's keys in main's order, then `knowledge.core` and `knowledge.crawl`, with `inbox.ai.reply` last. Both new knowledge descriptions say "off unless granted", and the contract test's starts-off assertions pass.
- **Findings:** `findings.json` and `findings.lock.json` are main's 35 entries byte for byte (a textual diff shows a pure append), plus F-36 (TINB3S10). No stale F-34 reference to TINB3's finding remains in the code, tests, ARCHITECTURE or BUILD_REPORT. The BUILD_REPORT security line now reads 36 findings, 30 closed.
- **Nothing dropped:**
  - Every file only main changed is identical to main.
  - Every file only TINB3 changed is identical to TINB3, except the declared F-34 to F-36 renames and the new test.
  - Every line either side added in the shared files is present. The exceptions are the counted or renamed lines the merge record declares, and the threat-model row above.
  - `packages/server/package.json` has both `@erp/knowledge` and `@erp/money`.
  - `matrix.test.ts` has main's reads and `spends` plus `inbox.ai.settings.get`.

## Commands and results

- `pg_ctlcluster 16 main start`: already running. `pnpm db:setup`: exit 0. `pnpm db:migrate`: exit 0.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: deleted 27, failed 0.
- `pnpm test packages/server/test/inbox/ai packages/server/test/ai packages/server/test/adapters packages/server/test/knowledge packages/db/test/tenant-tables.test.ts packages/api-contract packages/config packages/server/test/billing-stage`: exit 0, 84 files, 1872 tests passed. This includes TKNW's model tests (`test/ai/model.test.ts`, `test/knowledge/model.test.ts`).
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (1914 cases; tables 81/81, procedures 179/179, jobs 43/43).
- `pnpm kpi:k2 --gate`: exit 0, 100% (12945 of 12945).
- `node tools/checks/findings.mjs --schema`, `--inventory`, `--report`: each exit 0. `--schema` was run again after the fix: exit 0.
- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed".
- `pnpm verify` was not run, as instructed.

## Changed in the working tree (not committed)

- `docs/THREAT_MODEL.md`: main's print row restored.
- `docs/DECISIONS.md`: one record line at the end.
- `autobuild/kpi.json`: written by the KPI runs.
- This report.
