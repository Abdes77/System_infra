STATUS: DONE

# TIMPS1S12: acceptance and documents

This file was written a second time: the gate tool deleted the first when it issued the next attempt. The text is the first one's, from the builder's own copy; nothing was run or measured again for it.

Both points of the isolation review were real faults; a failing test showed each before the repair. The documents, the KPIs and the whole run follow.

Verify: exit 0 in 3105 s
Added to verify: 0.0 s

This was the second whole run. The first ended red after 3,254.4 s with 1 of 116,621 tests failed: "pnpm tenant:restore ends with the exit code" (`tools/tenant-restore/test/cli.test.ts`). It failed alone too, and my change had caused it: the restore hook imported the whole of `@erp/server`, so the restore command loaded Stripe's package as well, which writes a line of its own to stderr when it runs under this build tool. The hook now imports two small entries instead; the failing test was not touched, and a new test keeps the restore from loading the whole server. Then the whole run was made again, from the start. `Added to verify` counts new test files; this step only added tests to files that existed.

## The two repairs

1. **A page from before a restore could save over a plan it never saw.** The lock of `plan.save` is now the column `tenant.intake_projects.version`
   (renamed in migration 4000, `packages/db/src/schema/tenant.ts`, `packages/server/src/intake/store.ts`); the restore raises every column of that name by itself. The API's `planVersion` and `intake_runs.plan_version` stay.
   - Following the rename to its callers showed one more hole: the sweep deletes a removed project for good, so its last version was in no table. `intake.project.remove` now names it in the audit log and `REMOVALS` of the restore reads it there.
   - After a restore a project without a plan can show a `planVersion` above 0. Nothing in the server reads 0 as "no plan", but a comment in `packages/api-contract/src/contract/intake/plan.ts` ("0 before the first plan") is now true only until a restore. I left that file alone.
2. **A restore could loosen `ai.sends`.** `intake.stop` reads the live value before the restore and puts it back when it is the stricter (`packages/server-admin/src/restore/intake.ts`). A workspace without a value of its own counts with its preset, else the default. A looser live value goes back as the restore point says; the row keeps the raised version.

Seen red first, `vitest run packages/server-admin/test/restore/intake.test.ts` before the change: 5 failed, 18 passed (the old page's save was accepted; `ai.sends` came back as `examples` and `rows` where `off` was live). After: 24 passed, one of them new since (what the restore may load of the server).

Trials, each put back:

| Taken out | Result |
| --- | --- |
| the version in the audit entry of `intake.project.remove` | "a row the product deleted for good comes back above every version it had" fails |
| `s.project_id` in `nextSource` | "reads the files of its own project only, not one a colleague announced first" fails: the colleague's file is `staged` |

Not tried: each single condition of `keepSends`; a matrix of 8 cases holds it.

## Done when

| Item | Result |
| --- | --- |
| Tests of `packages/server-admin/test/restore`, `packages/server/test/intake`, `packages/server/test/isolation/intake.test.ts`, before the whole run | first 3 of 2,833 failed: two test files of the restore expect every table with a version to have been raised, and the made-up project had never been saved. The made-up row now has version 1; those files pass (54 passed), and all of them passed again in the whole run |
| Whole `pnpm verify` | exit 0 in 3105 s, uncut, in the background, nothing beside it: 2,711 test files and 116,559 tests passed, 34 files and 63 tests skipped. The copy is `.tmp/timps1-verify-TIMPS1S12.json` |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0; three suites, all pass |
| `pnpm kpi:k1`, `k2`, `k3`, `k4`, `k5`, `k6`, `k7`, each `--gate` | exit 0 each, readings below |
| `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/mark.slow.test.ts` | exit 0, 4 passed; `KIMP17 runs=0 setsOff=1000 byHand=1000 (of 1000 records each)` |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each, after the last change of the documents |
| `node autobuild/steps/timps1-gate.mjs deleted` | `timps1-gate deleted: ok` |
| `timps1-gate.mjs verify TIMPS1S12`, `added TIMPS1S12`, `fences` | `ok` each |
| Documents | ARCHITECTURE "Intake core (track TIMPS1)" and the sentence of 6k; HOWTO, two sections; HUMAN_TODO "Imports (track TIMPS1)"; BUILD_REPORT, last section; DECISIONS, seven lines; KPI_LOG, KIMP17; `autobuild/FINDINGS.md`, TIMPS1-F3 to F5. `docs/README.md` needed no change. No row in `autobuild/UI_DEFERRED.md` |

KPIs:

| KPI | Target | Reading |
| --- | --- | --- |
| K1 | 0 leaks | 0 of 4,169 cases, 0 failed; tables 142 of 142, procedures 331 of 331, jobs 72 of 72; 214 s |
| K2 | 100 % | 24,015 of 24,015 |
| K3 | list p95 300 ms, grouped total 1,000 ms | 35.2 ms, 547.9 ms |
| K4 | 0 failed requests, 0 jobs lost or run twice | 0 of 5,103 requests; 0 of 1,531 jobs, with `4000` to `4006` applied under load; latency p50 107 ms, p95 3,324 ms |
| K5 | signup 60 s, provisioning 5 s | 7.38 s, 1.14 s |
| K6 | navigation p95 150 ms, shell 350 kB | 62.3, 65.7 and 69.4 ms in three runs; 326.92 kB |
| K7 | 100 % | 70 of 70 |
| KIMP17 | 0 workflow runs for 1,000 imported records | 0; 1,000 with `setsOff` `workflows`; 1,000 for 1,000 made by hand |
| Staging | 250,000 rows in at most 600 s of job time | 16.5 s in TIMPS1S06d (12.1 to 13.0 s in its review); not measured again |

Before: K3 list p95 50.6 ms, grouped total 821.5 ms; K4 0 of 5,591 requests failed, 0 of 1,678 jobs lost or run twice; K5 signup 7.27 s, provisioning 1.43 s; K6 navigation p95 56.6 ms, shell 325.57 kB; K7 70 of 70.

Compared with the start: K1, K2, K4 and K7 are the same, K3 is better, K5 is 0.11 s slower at signup and faster at provisioning.

**K6 is at its target but worse than at the start.** All three readings lie 10 to 23 % above 56.6 ms, so it is outside both the 5 % and the spread of the three runs. The track changes no screen, and the log's other readings of 25 December run from 56 to 123 ms, so noise is likely. I did not measure main and the branch side by side, so that is not shown. The shell grew by 1.35 kB (0.4 %).

An earlier K1 run of this step was red: 7 of 4,169 cases failed, 245 s. The cause was my own change: I had given the shared made-up project version 1 in `packages/db/test/tenant-rows.ts`, and the isolation cases save under version 0. I took it back and gave the version to the restore tests only. No product code changed between the two runs.

Deploy:

- Seven additive tenant migrations, `4000` to `4006`. A database that already ran the old `4000` refuses to migrate and must be made anew; no hosted database has it. The five local ones were remade.
- Two optional variables: `INTAKE_FILE_MAX_CELLS` (default 1,500,000) and `INTAKE_FILE_MAX_ROWS` (default 250,000).
- About 1 GB of free memory for the process that runs the import job: the worker, and the client API too, whose cron runs it while no worker is alive. On a smaller worker lower the two variables to 500,000 and 100,000. Measured was the peak of the whole test process, not of a worker.
- No start-up check. Nothing is visible while `intake.core` is off.

Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing).

For the chain session:

- **TIMPS owes** the test that the start of an import with a `column_not_used` column asks about it, or names it in what the person confirms. For the open list of the pull request.
- **TIMPS owes TIMPS1-F5**: `settleRun` waits only for a cancelled import. One that a restore or a sweep ended while a slice still writes could be settled `refused` and then written. Covered today only because the sweep alone settles, 300 s after any end; a second caller must wait too. TIMPS1-F3 (a `handed` ledger row matches every version of its record) and F4 (projects of a member who left count to the limit) are recorded as well.
- **K1's time** against the 240 s of its suite: 319.7 s in S11, 256 s in S11b, 238 s after the last merge, 214 s here (229 s in an earlier run of this step). No limit raised, no case dropped.
- **TIMPA's changed call**: rows go along at every level of `ai.sends` but `off`, from the first 5,000 rows or 8 MB. `intake.plan.propose` with `goOn: true` takes `{ projectId, expectedVersion, goOn, useAi }`, `useAi` required; its answer is a union told apart by `'runId' in answer`: `{ runId }` without `goOn`, else all of `plan.get` with `stillToAsk`, `source`, `taken` and `dropped`. TIMPS1S08.md and TIMPS1S08b.md hold the full text.
- **TINT owes**, first thing in `integrations.plan`: `if (await isQuiet(ctx.db, w, 'integrations')) return;`, with a test.
- **T09E owes**, first thing in `webhooks.fanout`: `if (await isQuiet(ctx.db, w, 'webhooks')) return;`, with a test. The job is in main (`packages/server/src/webhooks/events.ts`) and does not ask yet; it must before an import can write.
- **Owner of `@erp/intake-files`** (Q40.101, half done): its copied types in `src/table.ts` are still there and should come from `@erp/intake`. Comments in `.dependency-cruiser.cjs` about it are out of date.
- **`.dependency-cruiser.cjs`**: `T('intake')` and `T('site')` stand twice in the list of `packages/server`. It allows nothing more.
- **`mayImport` in `procedures/csv-import.ts`** offers an `upsert` to a person who may update a type but neither read nor create it (finding 1 of S11).
- **An answer that breaks its contract** carries itself in the error's `cause`, for every procedure. An error reporter that sends `cause` would send it too.
- **`files.uploadStart`** counts every `uploading` row of a person towards its 50, source files too; it should ask for `kind = 'attachment'`.
- **TIMPS (preview and load)**: `load` clears `asked_at`; the first slice of a preview clears `result`; look with `ledgerOf` for `open` and `handed` rows before a row counts as new; `knownOf` is cut at 254 characters; empty cells follow C10; run `checkPlan` again at the load; `done: false` with nothing written means wait, not loop.
- **TIMPS2**: never pass `written_version` as `expectedVersion`; a link equal to the record's version means untouched, lower means changed here; settle older runs before a newer load; refuse an undo once its ledger is 30 days old; attack cases for the undo's id in `importMarkOf`.
- **TIMPD**: runs of kind `changes` need `topicOf(run)` in `askOrEndStuck`. **TIMPVW**: `progress` is cut to members named `since` and `mark`; a page that replaces a staged row sets its `source_key` to null.
- **T12I**: `markStagingStale` leaves uploaded files and `intake_source_info`, which hold personal data; they go after 30 days.
- **TIMPC**: an import may meet a unique value in a field the person may not see; it must not tell the person what is there. **TIMPP** has marked lines (`// TIMPP:`) in `targets.ts`: the CRM template has no concept bindings, so `Status` alone does not find a deal's stage.

Not verified:

- Nothing was tried on a hosted system, with a real bucket, scanner or AI provider.
- A machine with one core, and the memory of a real worker.
- How long the swap of a restore takes with very many staged tables.
- `pnpm test:e2e` was not run (out of scope).
- Nothing in the server writes the ledger yet, so the mark, settling and the links are tested with rows the tests made.

Screens owed:

- **Imports list**: `intake.projects.list`, `intake.projects.create`.
- **Files**: choose, hash in the browser, send, complete, state and error of each, remove: `intake.files.start`, `.complete`, `.remove`, `intake.collect.start`, `intake.runs.get`, `intake.projects.get`. The codes `row_too_large`, `reader_missing`, `too_many_cells` and the reader's others, `characters_removed` and `more_notices` need catalog text.
- **One table of a project** (columns, what they hold, first 20 rows): `intake.tables.get`, `intake.projects.get`.
- **Replaced tables after a collect**: why, rows before and after, "and n more" over 200, and a plain warning when `rowsAfter` is 0: `intake.runs.get`, `intake.projects.get`.
- **Mapping**: `intake.tables.get`, `intake.plan.get`, `.propose`, `.save`. It must show:
  - a `settled_by_person` of `dropped` at its column ("the assistant would have read this the other way"), not only in a list at the end, so that a real mistake of the person can be put right;
  - the columns of the two cases of S08b as waiting for the person, one plain sentence each on why, from the catalog in both locales (source `issues`, code `column_not_used`): a table taken out and put in again with another type, and a reference that had to go because the type it leads to was corrected;
  - a currency of the plan that is not the workspace's (TIMPS1-F2), and an agreed date order the model turned round (it is in `taken`);
  - "no plan yet" from `plan` being null, never from `planVersion` 0.
- **What the AI may see** (`ai.sends`): `settings.module.*`.
- **Staff app, plan tab**: the four intake limits.

Deviations:

- Files outside the list the brief names for the repairs, each needed by them: `packages/server-admin/src/restore/versions.ts` (`REMOVALS`), `packages/server/package.json` (two small entries the hook imports), `packages/server/src/settings-module/preset.ts` (new: `presetNameOf`, moved out of `resolver.ts`, which still exports it), and the tests that name the renamed column. `swap-support.ts` names the table, as the brief allows.
- The test that looks for tables whose rows are deleted for good did not see `deleteRows(tx, '<table>')`; it does now, so it checks more than before.
- The documents' sections in ARCHITECTURE, HOWTO and HUMAN_TODO and the three tests of `settled.test.ts` and `collect.test.ts` were in the working tree from an earlier attempt. I checked them against the code, corrected ARCHITECTURE and HUMAN_TODO, and saw the test of `collect.test.ts` red myself. I did not see the two of `settled.test.ts` red: they hold what the code already did.
- `docs/acceptance/suites.json` and `autobuild/kpi.json` changed only by the commands that write them (`pnpm accept:run`, `pnpm kpi:*`).
- One scratch database made by the test setup from the old migration (`erp_tpl_5874cd8549ce9ad6`) was left to that setup's own clean-up.

Skipped: none. No live check belongs to this step.

Rule 14: nothing searched; both repairs are platform-specific. Used: the restore's own hook (`before`), `EMPTY_FORMS`, `REMOVALS`, `resolveModule`, `presetNameOf`.
