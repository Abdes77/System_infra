STATUS: DONE

The cause is proven: the failing case read the whole of `platform.databases` twice at read committed, and three other files of K1 commit rows there. `database_touch` changes nothing it should not. The repair is one statement in one test file; no product code changed.

Full verify: not run here, by the brief (GitHub's run in TS6BS15).

## Done when

### Item 1, the cause

**Who commits rows to the shared `platform.databases` in a K1 run:** packages/server/test/isolation/client-functions.test.ts:1506 (ids `cf…`), dispatch-role.test.ts:282 (`k1queue_…`) and its case at about line 330 (`k1seal_…`, through `db:databases add`), hosting.test.ts:485 (`hs…`). Each deletes its rows at its end. The later cases of registry-worker.test.ts itself write one after the other in the same file, so they cannot be the cause.

**`platform_api.database_touch`** (packages/db/migrations/platform/3020_database_activity.sql:7) is one `update … set touched_at = now() where id = p_database_id and kind = 'dedicated'`. It inserts nothing, so it cannot turn 5 rows into 6. No leak.

**Made to fail on purpose.** A temporary copy of the case (`zz-proof.test.ts`, deleted) did something between the two reads. All runs without the repair:

| Between the two reads | Exit | Output |
|---|---|---|
| a second connection commits one row | 1 | `AssertionError: erp_client: expected Map{ …(6) } to deeply equal Map{ …(5) }` |
| waits until the real client-functions.test.ts, run beside it with K1's configuration, commits | 1 | the same line; new row `cf86c80c29638f3b0c` |
| the same with dispatch-role.test.ts | 1 | the same line; new row `k1queue_b9e53bd8e4e4` |
| the same with hosting.test.ts | 1 | the same line; new row `hs81fe77882917e44a` |

This is the exact message of TS6BS15's red run. In the last three the row is the other file's own; only the pause between the reads was made longer. Which of the three files hit the case in that run cannot be told: its report kept no ids.

### Item 2, the repair

packages/server/test/isolation/registry-worker.test.ts, case at line 147: the first statement of its transaction is now `set transaction isolation level repeatable read`, with a one-line comment. The case still compares every row of the table. packages/db/test/superuser.ts needed no option and is unchanged.

The same temporary copy with the repair:

| Between the reads, or in the function | Exit | Output |
|---|---|---|
| nothing | 0 | 1 passed |
| a second connection commits one row | 0 | 1 passed |
| waits for a row of the real client-functions.test.ts | 0 | 24 passed (both files) |
| planted: a second row of the case touched, inside the transaction | 1 | `erp_client: expected Map{ …(5) } to deeply equal Map{ …(5) }`, `- "touched_at": "2026-01-02T00:00:00+00:00"` / `+ "touched_at": "2026-12-30T12:30:29.790676+00:00"` |
| planted: `main` touched, a row the case did not insert | 1 | the same assertion |
| `database_touch` replaced in the transaction, without the `kind` condition | 1 | the same assertion |
| `database_touch` replaced, touches every row | 1 | the same assertion |
| `database_touch` replaced, touches every dedicated row when a dedicated id is given | 1 | `expected Map{ …(4) } to deeply equal Map{ …(4) }` (the last assertion of the case) |

### Item 3, the same race elsewhere

How: `git diff --name-only origin/main...HEAD -- '*.test.ts'` gives 107 files. The 21 `*.slow.test.ts` and `*.live.test.ts` run in neither K1, K2 nor the full verify and were left out. The other 86 were searched for the tables and catalogs of the brief and for before/after comparisons, and the hits were read; the files were not read line by line. registry-worker.test.ts is on main already, so it is not among the 107; the brief names it.

| File and line | What is compared | Can another file change it then? | Result |
|---|---|---|---|
| packages/server/test/isolation/registry-worker.test.ts:147 | all of `platform.databases`, twice | yes | **repaired** |
| same file, 215 | the row of `main`, twice | no file updates `main` in the shared database | safe |
| same file, 81 and 430 on | tenants of its own ids; `jobs.due`, `pgboss.job` | rolled back or own ids; the rest is in databases of its own (`createRegistryDatabases`) | safe |
| packages/server/test/isolation/client-functions.test.ts:1517 | `databases_list` | yes, but only `main` in it and the own id not in it | safe |
| packages/server/test/isolation/dispatch-role.test.ts:135 | grants of `erp_dispatch` against the list of the queue's objects | scratch queue schemas `pgboss_t_*` are left out; the rest comes from migrations | safe |
| same file, 431 | ids in `jobs.workers` of kind `drain` | yes; it takes only the ids that were added and looks at those | not a whole comparison |
| packages/server/test/isolation/definer-temp-types.test.ts:259 | `erp_%` roles of `pg_roles` | restore.test.ts of tools/backup makes `erp_gone_*` roles for a moment; they may run no function here and are skipped | safe |
| packages/server/test/isolation/fleet.test.ts:426, 720 to 748 | `pg_db_role_setting` of the four app roles, twice | no test, migration or tool sets one | safe |
| packages/server/test/isolation/knowledge-playbooks.test.ts:784, 832 | every tenant and queue table, twice | own scratch platform | safe |
| packages/server/test/isolation/regions.test.ts:355 to 415 | tenants, cursors | own two-region databases | safe |
| packages/db/test/isolation-probe.test.ts:140 | roles, memberships and settings in the catalog, twice | only its own prefix and the fixed app roles; a second run waits for its lock | safe |
| packages/db/test/regions/add-database.test.ts:42 | count of `platform.databases`, twice | own scratch database (`regionScratch`) | safe |
| packages/db/test/regions/placement.test.ts:389, registry/placement.test.ts:862, 891 | lists of `platform.databases` and tenants | own scratch database | safe |
| packages/db/test/queue-figures.test.ts:210, 215, 351, 589 | counts of `jobs.due` and failures, sessions | own scratch database | safe |
| packages/db/test/registry/sealed-path.test.ts:375 to 435, 445 | rows per tenant; the list of databases | own tenant ids; the list is of its own platform database | safe |
| packages/server-admin/test/databases.test.ts:42, 89 | `databases.list`; rows before and after | filtered to the run's own ids | safe |
| packages/server-admin/test/fleet/databases.test.ts:50 | `servedDatabaseIds()` | filtered to own ids | safe |
| packages/server-admin/test/fleet/asleep.test.ts:281 on, 490 on | rules and `jobs.overview` over the registry | rules get own ids; for a foreign row the fake opener refuses, so it adds nothing | safe |
| packages/server-admin/test/playbooks/work.test.ts:590 | all tenant tables, twice | own scratch platform | safe |
| packages/server-admin/test/databases/capacity.test.ts | lists of `platform.databases` | own scratch platform | safe |
| packages/server/test/health/queue-lag.test.ts:112 | `jobs.due` count | own scratch database | safe |
| tools/db/databases.test.ts:874, 890, 925, 958 | all rows of both registry tables, twice | own scratch database | safe |
| tools/backup/test/registry.test.ts:307 | live counts, twice | own database | safe |
| tools/standby/test/tables.test.ts:339, 387 | counts of `jobs.due` and the standby tables | own database | safe |
| `pg_stat_activity`, `pg_locks` in export-delete, capacity, databases, work, apply, dispatch, pools, registry, set.test.ts | waiting sessions | asked by the own pid, application name or own database, as a wait and not as a comparison | safe |

### Commands

- registry-worker.test.ts three times in a row: 9 passed, 9 passed, 9 passed.
- `pnpm kpi:k1 --gate`, once to its end, nothing beside it: exit 0, `K1: 0 leaks (4905 cases, 0 failed; tenant tables covered 163 of 163; tenant procedures covered 360 of 360; tenant jobs covered 82 of 82)`. It updated autobuild/kpi.json.
- `pnpm typecheck`: exit 0. `pnpm lint`: exit 0. `pnpm check`: exit 0. (`NEON_API_KEY` unset in every one.)

## Findings in tests of main (not changed)

Three cases list **every** non-superuser role of the server that may run a function, against a fixed list. packages/db/test/registry/pools.test.ts:385 and 438 commits login roles `ts6a_pools_…` that are members of `erp_client` or `erp_admin` while it runs, and those inherit the right:

- packages/server/test/isolation/experiments.test.ts:1175
- packages/server/test/isolation/experiment-figures.test.ts:942
- packages/server/test/sites/door/review-order41.test.ts:508

Shown in a rolled-back transaction with such a role: `experiment_off: {erp_admin,erp_client,erp_migrator,ts6a_pools_1_ab}`, and the same extra name for `revenue_put` and `door_count`. I did not see the three cases themselves fail. K1 is not touched by it, for it does not run pools.test.ts; the full verify can be, when the files overlap. A snapshot does not help there: it is one read. Likely repair: leave the scratch prefix out by name, not every role that is not `erp_…`.

Deviations: none. The proofs with real files ran one other file beside the temporary copy, not a whole K1 run.

Skipped: none. Rule 14: nothing generic was built, so nothing was searched.
