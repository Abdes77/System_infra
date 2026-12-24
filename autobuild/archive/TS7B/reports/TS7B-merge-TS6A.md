STATUS: DONE
# Merge of TS6A (pull request 140) into TS7B: heads 1d8fa6c3 and 97c0c027
`309cdd5d` merges `1d8fa6c3`; `5350549d` holds the repairs; `f858bc33` merges TS6A's final head `97c0c027dcaf269cd59636b351426141cf6204a6`
(migration 3000 fills the times of the registry rows by an update, one DECISIONS line); this report is the commit after it.

## Conflicts
| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/DECISIONS.md, docs/KPI_LOG.md | the added lines of both sides, this branch's first |
| autobuild/kpi.json | TS6A's readings (CHAIN.md rule 5: the merged head stands for `main`); K1 measured again |
| docs/acceptance/suites.json | TS6A's entries (rule 8); this track's own suites are not run again here, that belongs to its acceptance |
| packages/db/src/index.ts | both export groups (`region-sweep.ts`, `regions.ts`, `registry.ts`) |
| packages/db/test/write-path/exports.test.ts | both sides' names, in alphabetical order |
| packages/server/src/feed/expire-job.ts | both imports: `tenantDatabaseIds` with the fallback `configuredDatabaseIds` (TS6A) and the cursor `regionCursor('feed.expire')` (this track) |
| docs/DECISIONS.md, second merge | both sides' lines at the end; `pnpm contract:record` had nothing more to record |
| tools/contract-frozen.json | written by `pnpm contract:record`; its one line (`merge of: f4d34816…, 56d8b220…`, docs/contracts/tenancy.md) is in docs/DECISIONS.md unchanged, in the merge commit |

`feed-expire` never looped over tenants, so it has no `sweepLocalTenants`; that loop is in cron.ts and billing, which git merged alone.
Merged by git and compared, both sides whole: packages/db/src/{contract,env,platform-api}.ts, schema/platform.ts,
packages/server/src/index.ts, client-role.extras.json, client-functions.test.ts, isolation-inputs/platform-api.ts, .env.example,
docs/contracts/tenancy.md, and ARCHITECTURE, HOWTO, RUNBOOK, THREAT_MODEL, HUMAN_TODO, BUILD_REPORT (each side's added lines are all there).
autobuild/plan.json, state.json and steps/ are this track's: `git diff ccc51166 -- autobuild/plan.json autobuild/state.json autobuild/steps` is empty.
TS6A's code has no loop over tenants, and `region-sweeps` passes. Migrations 3000 (first text), 3001 and 3002 applied on a database that already had 3110 and 3112.

## Repairs (two test files, no product code)
1. packages/db/test/regions/functions.test.ts, six cases, `NO_DATABASE`: TS6A's trigger `tenants_place` refuses a tenant of a region
   without an accepting shared database, and the fixture planted `na`, `ca` and made-up regions on `main`. The fixture now
   registers one database row per region first. No assertion changed.
2. packages/db/test/regions/env.test.ts, one case: TS6A renamed the function it reads, `tenantDatabaseIds(env)`, to
   `configuredDatabaseIds(env)`, and gave the old name to the registry's list (options, a promise). Two calls renamed, same expected values.

## Local databases after the second merge
The eight databases of `pnpm db:setup` held set-up and test data only (accounts only in `erp_test`, all on reserved test domains; test rows in `erp_multi_a` and `_b`), with no open connection: dropped and made again. The test setup itself replaced the scratch template `erp_tpl_…` (its name is a hash of the migrations). Nothing else was dropped.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install` (lockfile unchanged) / `pnpm contract:record` / `pnpm db:setup` / `pnpm db:migrate` | 0 each | 2 / 1 / 1 / 1 |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` (on the merge commit) | 0 / 0 / 0 | 53 / 4 / 74 |
| the named tests, first run: 7 failed, 2018 passed (repairs 1 and 2) | 1 | 70 |
| the named tests, packages/db/test/hosting, packages/jobs/test/region-loops.test.ts and packages/server-admin/test/tenants/region.test.ts, after the repairs: 58 files, 2035 passed | 0 | 69 |
| `pnpm kpi:k1 --gate`: 0 leaks, 2542 cases, procedures 226 of 226 | 0 | 218 |
| a first full `pnpm verify` on the old tree: stopped by me when the new head came, does not count | - | - |
| on the final tree: `pnpm db:setup` / `pnpm db:migrate` / tests of packages/db/test/{registry,regions} (12 files, 133 passed) | 0 each | 1 / 3 / 18 |
| on the final tree: full `pnpm verify`, to its end: 59,665 passed, 48 skipped, 0 failed | 0 | 1372 |

## Names in the briefs that differ, seen in passing (not the full name check of stop 1)
- TS7BS11: `addDatabase` is to refuse a region without a row in `platform.regions`, but tools/db/databases.test.ts (lines 338 and 399) adds
  databases in made-up regions (`z…`, `y…`) through the command. The brief does not name that file: those two cases need region rows first.
- TS7BS10, TS7BS11: `addDatabase`, `setDatabase` and `setCredential` are in tools/db/databases.mjs today. packages/db/src/registry-write.ts,
  packages/db/src/migrate-targets.ts, packages/db/src/hosts/ and tools/standby/, and `assertSafeDbRoleAt` (TS7BS13), are not in the tree: they come with TS6B and TS7A.
- TS7BS08: `createScratch(prefix)` of packages/db/test/registry/scratch.ts takes only prefixes `erp_ts6a_<word>_` and answers a name, so it does not replace `regionScratch()` as it is.

## Not checked
- K1 was measured before the second merge (its isolation suites ran again in the full verify).
- K3, K4, K5, K6 and the browser suites were not run on the merged code: kpi.json holds TS6A's readings for them.
- `pnpm test:split` was not run (it fails nine tests on `main` without either track, finding TS6A-F5), nor `frozen.mjs --reviewed`.
- `feed-expire` now lists the registry's databases of every region: a deployment expires another region's database when it holds its credential. TS7BS13 closes it; no second region exists today.
