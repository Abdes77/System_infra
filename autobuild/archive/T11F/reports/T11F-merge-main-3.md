STATUS: DONE

Merge of origin/main 406ae9800 into claude/final-build-t11f-a (HEAD 44eb486a9), with the four repairs. Everything is staged and nothing is committed; `MERGE_HEAD` is present.

**Read first**
- KL5 and K3 stay `missed`. K3 was not measured again. KL5 got one more reading, a good one (376 ms), which does not change its verdict.
- In production a tenant export or deletion now needs the ops store bucket. Without `OPS_S3_BUCKET` both fail `no_store`; the app itself starts.
- `node tools/checks/frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` read real merge commits, so they only mean something after the commit. On a commit object of the staged tree with both parents, in a scratch clone, both exit 0.
- `pnpm test:e2e` was not run, as asked. The export button (`apps/admin/src/views/tenants/overview.tsx`) uses `lifecycle.exportLink`, which changed.

## Code conflicts

| File | Resolution |
| --- | --- |
| `packages/db/src/index.ts` | TS6D's (d675b8be1), both export lists |
| `packages/db/test/write-path/exports.test.ts` | both lists, in name order |
| `packages/server-admin/src/procedures/export.ts` | TS6B's (a909c34c5): T11F's operation plus the log row |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | TS6B's (23d61ae47) |
| `packages/server-admin/test/export-delete/object-order.test.ts`, `tools/rehearse/restore.mjs` | TS6D's, which is T11F's side |
| `docs/contracts/tenancy.md` | main's text with T11F's sentence in clause 1.7; merge record line added |
| `tools/contract-frozen.json` | `pnpm contract:record` |
| `tools/accept/suites.json` | by hand, below |
| `docs/acceptance/suites.json` | main's entry where both ran a suite, T11F's where only T11F did; T11F's three suites run again |
| `docs/acceptance/k3-vs-base.json` | T11F's, because the K3 row of the build report cites it; main's figures stay in `docs/KPI_LOG.md` |
| `autobuild/kpi.json` | main's K4 and K6, T11F's own entries; K1, K2, KL3, KL4 measured again |

The shared documents keep both sides. `pnpm install` left the lockfile as main has it.

An older T11F record line for `tenancy.md` (8d39085f…) was a merge line whose parent main's TS10A line now also names. A hash may be a parent once, so it became a change record in TS6B's words, with `T11FS01.review.md` as its review, because TS6B's own review report is not on this branch.

## Breaks git did not mark

- `packages/db/src/purge.ts` used the synchronous pool: now `openTenantPool` and `tenantStatement` (TS6D's file, with its case 5c in `sealed-path.test.ts`).
- `lifecycle/archive.ts` and `lifecycle/alert-rules.ts` called the now asynchronous `datedPartsDatabaseIds`: TS6D's repair, merged with T11F's later changes to `archive.ts` and its test. When the registry cannot be read, the archive goes on with the environment's databases.
- `logged.test.ts` did not know T11F's openers: TS6B's entries.

TS6B resolved `purge.ts`, `archive.ts` and `alert-rules.ts` a little differently from TS6D. The later of those two tracks to merge will meet that conflict.

## Main's new tables that name a tenant

| Table | Deletion | Export |
| --- | --- | --- |
| `tenant.import_schedules`, `network_policy`, `ai_conversations`, `ai_messages`, `country_pack_entities`, `inbox_widget_sessions`, `inbox_wa_templates`, `record_type_placements`, `record_type_columns` | by catalog | by catalog |
| `tenant.record_type_move_dirty` | by catalog | left out (`transient`), as on main |
| generated tables `tenant.rt_m_…` | by catalog; read in the code, not tested with a moved type | by catalog, same remark |
| `platform.record_type_moves` | foreign key with cascade | not exported, as on main |
| `hosting.tenants`, `meta.generated_migrations` | row stays, main's rule | not exported, as on main |

T11F adds no table to schema `tenant`, so the restore manifest needs nothing. Its platform tables were already classified in `restore/outside.ts`.

## The four repairs

Each was taken out once and the tests run.

| Repair | Lines from | Fails without it |
| --- | --- | --- |
| a. `tenants.export` | a909c34c5, unchanged | `logged.test.ts`: 2 cases ("tenants.export", "answers an error and hands out no database …") |
| a. `exportLink`, `archiveLink` | 23d61ae47, unchanged, with its tests and its ARCHITECTURE and DECISIONS lines | `logged.test.ts`: 5 cases |
| b. export source | 2300fe92b, only `branch.ts`, `branch.test.ts`, two DECISIONS lines and the `NEON_PROJECT_ID` line of `.env.example` | `branch.test.ts`: 2 cases with the old file, 1 with only the environment check gone |
| c. `purgeTenantBatch` in `OPENER` and `DIRECT` | new; 23d61ae47 does not have it | with the names and no entry, `logged.test.ts` names `lifecycle/delete.ts:651` |
| d. `pnpm db:parts` | new, output line only | `parts-cli.test.ts`, "finishes the copied runs …" |

- **b:** the expectation that asserted the fallback changed; the reason is in `docs/DECISIONS.md`.
- **d:** TS6B's repair (2509700ce) needs its `migrate-targets.ts`, which main does not have, so only the line was written: `database <id>: archive <part>: stays copied, not dropped: no migrator URL of this database here`. The exit code does not change. One expectation of `parts-cli.test.ts` changed: it wanted silence for such runs and now wants the lines.

Not taken from 23d61ae47: `packages/db/test/migrate/all.slow.test.ts` and its `.env.example` line.

## Suite timeouts

Where both sides lowered a timeout the lower one stands. The core then came to 12,905 s, over its cap of 12,600 s, so seven were lowered after measuring each on the merged tree:

| Suite | From | To | Measured (earlier) |
| --- | --- | --- | --- |
| `kpi:lifecycle:kl4` | 400 | 300 | 150 s (176.7 s) |
| `kpi:lifecycle:kl3` | 90 | 60 | 29.5 s (32.4 s) |
| `lifecycle:slow` | 75 | 50 | 24.4 s (27.2 s) |
| `signin:takeover` | 75 | 40 | 14.6 s |
| `signin:routes`, `existing-sessions`, `library-facts` | 75 | 30 | 7.6, 8.2, 7.7 s |

Now 12,580 of 12,600 s and 15,875 of 16,200 s. No limit raised, no `minPassed` changed, 100 suites, none dropped.

## Closing lines

- `autobuild/FINDINGS.md`: T11F-close-1 to -3. T11FS17 had already written T11F-17-1 to -8.
- `autobuild/FABLE_OWED.md`: eight rows. T11FS01, 05, 08, 09 and 10 stay owed (isolation or permissions); the plan review, T11FS02 and T11FS14a are closed as done on Opus by COORDINATION section 13. The sorting is mine.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:migrate` | ok; 23 files applied to `erp_dev` |
| `pnpm typecheck`, run before the last edits; again inside `pnpm verify` | exit 0 |
| `pnpm lint`, `pnpm check` | exit 0; before the repairs lint failed on the format of `suites.json` and check on the record line above |
| db `dated`, `lifecycle`, `registry`, `write-path`; server-admin `lifecycle`, `tenant-access`, `export-delete`, `cron` | 37 files, 390 tests passed |
| the `ERP_SLOW_TESTS=1` command of the task | exit 0: 24 files, 238 tests |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 3,043 cases, tables 106 of 106, procedures 250 of 250, jobs 54 of 54 |
| `pnpm kpi:k2 --gate` | exit 0: 19,052 of 19,052 |
| `pnpm rehearse:restore` | exit 0 |
| `pnpm rehearse:archive` | exit 0: 0 of 5,102 failed, longest save 376 ms |
| `pnpm verify`, one full run | exit 0 in 2,066.5 s: 1,867 files, 76,255 tests passed, 50 skipped, none failed |
| staff app loaded with `NODE_ENV=production` and no variable set | starts; the ops store is null |
| `ps -ef \| grep -c "[v]itest"` | 0 |

After `pnpm verify` only this report was written. The tests of the other changed packages ran inside it. No test failed by chance.

`node tools/checks/report.mjs --extras` exits 1 on one line that comes from main: `test:split` is `fail` in main's build report and `pass` in main's `docs/acceptance/suites.json`. It is not part of `pnpm check`. Not changed.

`pnpm verify` takes twice its step limit of 1,000 s on this machine.

## For the independent reviewer

1. `logLink` in `procedures/lifecycle.ts` and the order in `procedures/export.ts`: no row, no link and no operation.
2. `sourceOf` in `lifecycle/branch.ts`: no path asks the platform's Neon project for another database's rows.
3. `purge.ts`: the batch purge reaches only the database `platform.tenants.database_id` names, cached up to 60 s.
4. `unreachedArchiveRuns` and the changed expectation in `parts-cli.test.ts`.
5. The generated tables `rt_m_…` in deletion and export, which no T11F test covers with a moved type.
6. Clause 1.7 of `docs/contracts/tenancy.md` and the rewritten record line.

Deploy: migrations `platform/1130_lifecycle_ops.sql` and `tenant/1135_purge_batch.sql` (additive, no online step). New variables, all optional at start: `OPS_S3_BUCKET`, `OPS_S3_REGION` (default `eu-central-1`), `VANYRE_AWS_ACCESS_KEY_ID`, `VANYRE_AWS_SECRET_ACCESS_KEY` (admin project and staff worker), `LIFECYCLE_TICKS` (staff worker; `off` stops the tick), `OPS_DIR` and `OPS_SIGNING_SECRET` (local only). `NEON_API_KEY` and `NEON_PROJECT_ID[_<ID>]` exist already and now also switch exports to a Neon branch. No start-up check and no new feature key (`admin.core` covers the procedures). A missing variable cannot stop a hosted app from starting. Without `OPS_S3_BUCKET` in production, exports and deletions fail `no_store`, and that includes the automatic deletion of closed tenants, which starts with this merge: set the bucket (HUMAN_TODO 2.T11F-1) first.

Deviations: `rehearse:restore`, `rehearse:archive` and the three T11F suites were run beyond the task. The scratch check left unreferenced commit objects in `.git`.

Skipped: `pnpm test:e2e`, left to the session that started this work.
