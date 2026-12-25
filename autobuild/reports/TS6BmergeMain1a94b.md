# TS6B: merge of main 1a94b9df1, and the tests on the whole

Verify: exit 0 in 2878 s

That is the second full run, at 157d52613 (116413 tests passed, 64 skipped). The first was red on one test of main that ran out of time (TS6B-F14, below). After the second only this report and a word in FINDINGS were written.

Merge commit 67e6e680d, parents 7ec7681ee and 1a94b9df1. Nothing was pushed, `ab.mjs` did not run, no hosted database was asked, `NEON_API_KEY` was unset in every command. **Owed: an independent review** (last section); this work touches tenant isolation, roles and credentials.

## Conflicts and what was kept

Nine files, no others.

| File | Kept |
| --- | --- |
| `packages/db/src/archive-drop.ts` | the databases of the registry (ours); a paused deletion is not waited for (main) |
| `packages/server-admin/src/lifecycle/operations.ts` | main's switch and clock; ours `OTHER_REGION`, `servedElsewhere`. New: `servedHereSql(region)`, the regions this server serves as a SQL list |
| `lifecycle/auto.ts` | main's `due` with `servedHereSql('t.region')`: candidates, the untold count, the insert and the skipped ones leave out workspaces of another region |
| `lifecycle/delete.ts` | our refusal of another region now sits in main's `mayDelete`, right after "not closed", so it is asked at the start, at the retention and at the line where removal begins |
| `lifecycle/alert-rules.ts` | both; main's `deletion_untold` counts only workspaces this server may delete |
| `procedures/delete.ts` | both sides' imports |
| `packages/server/test/billing/advance-support.ts` | main's `holdOthers`, our claim by region |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | every line of both sides |

- **Read for meaning, joined by git alone**: main brings no migration and no new sweep over tenants or databases (`region-sweeps` ok over 866 files). `ci.yml` is main's form with 5 shards, and this branch's own additions joined without a conflict (migration of the registry's databases, version gate, North American deploy). `autobuild/plan.json`, `state.json` and `autobuild/steps/` are ours, unchanged.
- **No** migration was changed, no clause of a frozen contract is lost, no test limit, suite limit or `minPassed` was loosened. `minPassed` is main's: `test:e2e` 216, `test:a11y` 31.
- **The TS6BS14 review (1c210fd73) fits the join.** Its open item, a database whose dispatch URL alone fails raises no alert, is settled by the join: `worker_down` opens. DECISIONS says that its line is overtaken.
- **New cases in the merge commit**: `lifecycle/line.test.ts` "its region changed first: the deletion ends other_region at the line and removes nothing (TS7B-F4)"; `lifecycle/alert-rules.test.ts` has a workspace in `na` in the untold case.

## Repairs after the first run

The first run of the groups had 15 red cases. All are in tests of the joined tracks.

**Product code, one change** (`packages/jobs/src/drain.ts`): what a drain pass remembers of the last list of databases was kept per role; it is kept per region and role now, so the list of one region never answers for another. A process has one region, so this showed only in a test that plays two. `@erp/jobs/testing` has `resetDrainLists`.

**Tests, with the reason:**

| Test | Reason |
| --- | --- |
| `packages/jobs/test/registry-databases.test.ts` (2) | TS7B's region guard and TS6C's "`main` is worked on while the list fails" meet. **The guard stands**: a client process that never read a list opens no tenant database, `main` included. The two cases read a list first. New case: a process that starts cold opens the queue of `main`, its job fails with 42501 and runs once a list was read |
| `packages/server/test/regions/database-loops.test.ts` (1) | the `na` part starts with an empty memory; it expects one `regions.list_failed` and the drain's own `drain.error`, where it expected two of the first. Added: a process that knows its list goes on when the list fails, and touches nothing of the other region |
| `packages/db/test/regions/env.test.ts`, `registry-env.test.ts`, `registry/dispatch.test.ts`, `registry/touch.test.ts` (7) | the dispatch URL comes from the registry too; a credential URL may not carry `application_name` (TS6BS14); the guard reads the list once; the new log lines are expected exactly. The cases on `openQueue` moved from `env.test.ts` to `dispatch.test.ts` |
| `packages/server-admin/test/fleet/databases.test.ts` (1) | the two queue rules do not ask a database without a usable credential, they report it `down`; all five are still reported |
| `tools/backup/test/registry.test.ts` (4) | migration 3115 refuses the id `ded-1`, which the case needs to show two ids with one name in the store. Only an old row can have it, so the scratch database gets it with the check off, and the check is put back. The other three were red only because a row was left behind |
| `packages/db/test/hosts/create.slow.test.ts` | an unused import |

## Opening of a region (point 4)

Both files passed, so `TS6C` is out of `OPENING_WAITS_FOR` (`tools/regions/set.mjs`, its comment and test, RUNBOOK, ARCHITECTURE, THREAT_MODEL, HUMAN_TODO, HOWTO). **North America stays closed** by `TS7B-F2`, `TS7B-F4`, `TS6B-F6` and `TS6B-F7`. The runbook names the two conditions before the steps and again in step 8: the copy job with `BACKUP_DATABASES=registry`, and `DISPATCH_TENANT_DATABASE_URL_<ID>` for a hosted database until TS6BS14d.

F29 stays open: until TS6BS14b and TS6BS14d nobody runs `pnpm db:create` or stores a `dispatch` credential for a hosted database.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate` (local) | exit 0 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 (57 warnings of lint) |
| `pnpm contract:record`, `frozen.mjs --reviewed`, `ts6b-checks.mjs frozen` | nothing to record; ok, 54 files; ok |
| lifecycle and billing tests | 524 of 524 |
| `packages/db/test`, `tools/db` | 4612 passed, 7 failed, 1 skipped; repaired |
| `packages/jobs/test` | 269 passed, 2 failed, 3 skipped (split only); repaired |
| server: isolation, regions, portal, feed, background, billing, auth, health, domains, signup | 5548 passed, 1 failed; repaired |
| `packages/server-admin/test` | 2458 passed, 1 failed, 8 skipped; repaired |
| tools: dev, seed, regions, backup, accept, standby, checks, deploy | 1595 passed, 4 failed; repaired |
| the repaired files and those around them again | 960 passed, 1 failed (`database-loops`); after its repair the jobs, regions and registry part again, 723 passed; 3 skipped (split only) |
| slow tests: hosts, migrate, generated/registry, fleet, `server-admin/test/databases`, lifecycle, `tools/db` | 825 passed, **2 failed: TS6B-F9** |
| slow tests: `regions-signup`, `tools/standby/test/setup` | 11 of 11 |
| suites timed with `pnpm test` on a quiet machine | `registry` 10.9 s of 36, `regions-guard` 40.5 s of 83, `regions-signup` 20.0 s of 41 |
| `pnpm kpi:k1 --gate` (at b770fce99) | exit 0: 0 leaks in 4035 cases, 133 of 133 tables, 317 of 317 procedures, 69 of 69 jobs; 213 s |
| `pnpm kpi:k2 --gate` (at 7b8b219f8) | exit 0: 23864 of 23864; 80 s |
| `pnpm verify`, run 1 (at 7b8b219f8) | **exit 1** in 3570 s: 116412 passed, 1 failed (TS6B-F14), 64 skipped |
| `pnpm verify`, run 2 (at 157d52613) | **exit 0** in 2878 s: 116413 passed, 64 skipped |

Not run: the other slow tests of `tools/standby`, the browser suites, `pnpm test:split`, the acceptance run.

## Red, and why

- **TS6B-F9** (main's): `lifecycle/stack.slow.test.ts` "drops the old month with finishArchiveRuns once C is gone", twice, in the last week of a month. FINDINGS names it, seen on main b069e2035 before.
- **TS6B-F14** (new; main's file): `packages/builder/test/datasource-editor/editor.test.tsx` "adds, moves and removes columns by buttons …" ran into its 5 s limit in run 1 (5026 ms). `packages/builder` is the same here and in main. Alone it takes 3.0 to 3.5 s in both trees, and 4.0 to 4.1 s on main with all four cores busy. **It was not seen red on main**; that it is a matter of time follows from the equal code and times. The test was not touched.
- `ts6b-checks.mjs suites` stays red until TS6BS15, because TS6C's suites `sleep`, `worker-registry` and `backup-registry` are not in the list. That was so before this merge.

F4 of the last review is still open and stands in FINDINGS as **TS6B-F13**.

## Acceptance budget

Core **12,596 of 12,600 s**, all **15,851 of 16,200 s**, 112 suites, unchanged by the merge: 4 s are free. TS6C's three suites (56, 32 and 21 s) do not fit in the core as it is. This branch's own limits hold at 1.5 times the slowest recorded run; some of main's do not (for example `test:e2e` 2400 s after a run of 2179.7 s), and main's were left as they are.

## Not seen by an independent reviewer

- 9a00ea71c, repairs of the review of the merge of main 25691b4a5.
- 2fdcad9f7, the join of TS6BS14 with that merge, and 2c8cc7866 (its report).
- 66198f45d, the join into this branch; it differs from git's own merge in `docs/DECISIONS.md` only.
- 67e6e680d, this merge: the nine files above, `line.test.ts` and `alert-rules.test.ts`. `git show --remerge-diff 67e6e680d` shows exactly what was written by hand.
- c6816b8d0 and 92ea51409, `drain.ts` and all test repairs; b770fce99, the import.
- 993bbfce7, `TS6C` out of `OPENING_WAITS_FOR`.
- 7b8b219f8 (`autobuild/kpi.json`), 157d52613 and the commit of this report: records only.

Look first at `lifecycle/{operations,auto,delete,alert-rules}.ts` and at the cold start in `registry-databases.test.ts`.
