Verdict: sound

Merge 6bc3437ceb (TAS1 d9505438e1 with main 2efc83bb8f; merge base ebb138158a), and 270237fae8, which only corrects the findings count. Independent review; no code was changed.

## Findings

1. Low, evidence only: `autobuild/kpi.json` is main's side wherever both had measured. K1 says 167 of 167 tables and 369 of 369 procedures, counted without TAS1's table and procedures, and K4 no longer names 4610-4613 as migrations applied under load. Failure: the file reads as a measurement of the joined tree and is none. Repair: measure K1 and K4 again on the joined tree at the closing.

Nothing of higher severity. No code repair is needed.

## The five questions

1. Nothing dropped or changed. The merge was made again with `git merge-tree` and compared with the commit: only the 11 conflicted files differ from the automatic result. A count of every line (parent 1 + parent 2 - base) over the 36 files both sides changed leaves differences only where a conflict was joined by hand, all of them read:
   - `packages/server/src/adapters/model.ts`: no line lost. TAS1's options (time per step, one tool at a time, asynchronous `stopWhen`, `onRefusal`, `attempt`, `onCutStep`) stand beside main's `toolChoice`; `maxSteps` is 1 and no last-step note is sent when a tool is forced. The header still documents AI_STAND_IN_FILE, and its test passes.
   - `packages/api-contract/src/quota.ts`: all six procedures.
   - `packages/server/test/assistant/beyond.test.ts`, `limits/beyond.test.ts`: the union of keys and paths. No assertion lost.
   - `packages/db/test/tenant-tables.test.ts`: 68 restore, 76 keep, ten transient (main's nine and `assistant_turns`); passes against the manifest.
   - `docs/security/findings.json` and its lock: union, 139 findings with 139 different ids; the report's line says 139 since 270237fae8.
   - `docs/BUILD_REPORT.md`, `DECISIONS.md`, `KPI_LOG.md`, `autobuild/FINDINGS.md`: both sides kept. `docs/acceptance/suites.json`: the newer run of one suite kept.
   - Files only one side changed are identical to that side; the merge changes no file outside the two sets.
2. No statement in the restore rule is needed.
   - `assistant_turns` is `transient` and `ai_proposals` is `keep` (`packages/db/src/tenant-tables.ts:305`, `:159`): a restore stages neither. Asked in the test database, `tenant_fn.rule_of_restore` answers `refuse` for both, because `erp_admin` may not write them; so the functions cannot rewrite them either. `swap.test.ts:138` holds `assistant_turns` in its list of tables that stay live, and passes.
   - The new columns of `ai_proposals` have no foreign key to a restored table. A restore raises record versions (`raiseVersions` in `restore/swap.ts`), so a proposal from before it does not meet its old version again.
   - Order: the runner applies every file not yet recorded, by name (`packages/db/src/migrate.ts:237`, `:481`), so 4610-4613 run on a database that already has main's up to 4700. They need only `ai_proposals` (1330); no other tenant migration names either table except 1320 and 1330. The other way round, 3811-3815 only create functions and look tables up when called.
3. The rows are right (`packages/server/src/assistant/rules/inbox.ts`).
   - `leads.merge` and `leads.suggestions.accept`: `never`. A test holds them there.
   - `settings.bindLeads`, `leads.settings.set`, `leads.assessNow`, `leads.suggestions.dismiss`: `always`, so a person confirms each. None has `covers`, so none can run unasked.
   - `leads.settings.get`: a read with grounds `none`; it holds settings only. `leads.assessment.get`: a read with `overflow`, right because it gives a lead's values without the type. `leads.suggestions.list`: names both leads of each pair.
   - Versions: the only one main brought is `expectedVersion` of `leads.settings.set`, which the contract requires, so no `needs` is due. TAS1's test over all rows (`rules.test.ts:106`) passes with main's rows in it. `assessNow` is `once`, as each call spends.
   - The new jobs on leads read types the reaction `inbox` already covers (`packages/server/src/inbox/sweep.ts:120`), so no record they read is saved unasked.
4. No use is uncounted or counted twice through the join.
   - A forced call adds its tokens in `onLanguageModelCallEnd` only, and `onStepEnd` skips them (`if (!forced)`); every other run counts in `onStepEnd` only.
   - The assistant forces no tool. It counts each finished step in `onStep` and a cut one by estimate in `onCutStep` (`turns/call.ts:286-317`), and does not add the usage of the error or the result again.
   - `inbox.leads.assessNow` through the assistant passes the same quota gate as over HTTP (`assistant/beyond.test.ts`); its model call runs later in a job, counted there and not in the turn.
5. `git diff --stat 2efc83bb8f 6bc3437ceb -- autobuild/archive` is empty.

## Read and run

Read: the merge's conflicts, `model.ts` (the steps run), the rule rows, types and new contract of the inbox, 3815, 4610-4613, the migration runner's order, the assistant's `call.ts` and `budget.ts`, `inbox/ai/model.ts`, the reactions, parts of `restore/swap.ts`.

Run, all green: 327 tests in 10 files (`packages/db/test/restore`, `tenant-tables`, both `beyond`, the assistant's `rules`, `grounds` and `card`) and 184 in 10 files (`model-steps`, `stand-in-file`, `model-callers`, `turn-budget`, `turn-limits`, `reactions`, `hidden-rules`, `inbox/ai/route`, `server-admin` `restore/swap`, `isolation/tenant-restore`). An earlier, wider run of the second group, with all of `server-admin/test/restore`, ended at my time limit without a result; its other files were not run.

Not done: `pnpm verify`, `pnpm check`, type check, browser tests, any KPI. The upgrade of a database that stands at main's migrations was judged by reading, not run. The steps of TAS1 and TINB4 themselves were not reviewed again.
