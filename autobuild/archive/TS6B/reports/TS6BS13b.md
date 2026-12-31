STATUS: DONE

Verify: exit 0 in 2441 s
TS7B-F3: closed by TS6BS09b: yes | packages/db/test/generated/registry.slow.test.ts | makes the move of a tenant of region na there, and fails it without the credential of its database (TS7B-F3)

`NEON_API_KEY` was unset in every command. All runs were on 25 December 2026 (UTC), one UTC day; no `erp_tpl_*` had to be dropped.

## Built

1. `NEON_REGIONS` has `na: 'aws-us-east-1'`; `ca` stays refused.
2. `addDatabase` refuses a region without a row in `platform.regions` ("no region has that id; the regions are eu, ca, na"); `to_regclass` is asked first.
3. `pnpm db:databases set` prints one line on stderr when its change leaves an open region without a shared, active, accepting database (`openRegionsWithoutDatabase` beside `setDatabase`); exit 0 and stdout as before.
4. The two cases of tools/db/databases.test.ts insert their made-up region first (`madeUpRegion`); no assertion changed. The search found no other made-up region.
5. `isServed` asks `unlistedRegion` for an id no list names, in the control plane's deployment only.
6. Migration 3115 (`databases_id_check`, not valid) and the same check in the Drizzle description. 3115 was free on every branch.
7. `OPENING_WAITS_FOR = ['TS6C', 'TS7B-F2', 'TS7B-F4', 'TS6B-F6', 'TS6B-F7']`. The `oauthForward` finding is TS6B-F7. TS6C stays: `git ls-tree origin/main autobuild/archive/TS6C` prints nothing.

## Done when

- `node autobuild/steps/ts6b-checks.mjs regions TS6BS13b`: "ts6b regions: ok, the list that keeps North America closed says what is still open". `ts6b-checks.mjs report TS6BS13b` is ok too.
- `pnpm db:migrate` twice, then `pnpm db:migrate --target multi --all`: each exit 0. First run "1 file(s) applied" (3115), second "0 file(s) applied", multi "1 file(s) applied". `ts6b-checks.mjs frozen`: "ts6b frozen: ok, every frozen contract file is reviewed".
- Test files, slow ones included, by `ts6b-checks.mjs tests <files>`:
  - list of check `gate`: "ok, 610 test(s) of 40 file(s) passed, none skipped" (76 s). I ran that list through `tests`, not the `gate` command itself; its other lane (typecheck, lint, check) passed inside `pnpm verify`.
  - list of check `tests`: "ok, 85 test(s) of 7 file(s) passed, none skipped" (48 s). all.slow.test.ts was green (TS6B-F10 did not show).
  - New files: add-database.test.ts 16 cases, add-database.slow.test.ts 5 cases.
- `pnpm kpi:k1 --gate`, run alone: exit 0, 3873 cases, 0 leaks, 0 failed, 244 s. Limit of `kpi:k1` in tools/accept/suites.json: 240 s, so: missed on time, complete run passed.
- `pnpm verify`: exit 0, one full run to its end; 97522 tests passed, 64 skipped. No code was changed after it.
- docs/DECISIONS.md has five lines `- TS6BS13b: …`, for items 2, 3 (with `databases.update`), 5, 6 and 7.

Checked by breaking the code for a moment (put back each time, before the runs above):
- `isServed` without the region question: the new dispatch case is red (`old` is listed).
- `isServed` without the regional refusal: the assertion for the deployment of `na` is red, and three other cases.
- the registry's databases taken out of `ownerTargets`: the new case for TS7B-F3 is red.

## Regions that `platform.regions` does not name

Read after the verify run.

| Database | `platform.databases` | `platform.tenants` | Written by |
|---|---|---|---|
| `erp_dev` | none (1 row) | none (0 rows) | |
| `erp_test` | 5 of 11 rows: `region-flt…`, ids `rgflt…`, note "list test" | 5, one in each of those | packages/server-admin/test/tenants/list.test.ts (by SQL, one of each per run, not removed) |
| `erp_multi_platform` | none (2 rows) | none (0 rows) | |

The query for ids that break 3115 found no row in `erp_dev`, `erp_test`, `erp_multi_platform` and `erp_moved_platform`, before the migration and after the verify run. The ids that tests insert by SQL (`git grep "into platform.databases"`) fit the pattern in the places I read, and the full run is green with the constraint.

## Notes

- Deviations: none in behaviour. The brief's example for `eu` says "every sign-up now ends in `NO_DATABASE`"; the line reads "every sign-up there now ends in NO_DATABASE". One case more than asked in local-databases.test.ts: an id without a row stays the control plane's while `database_region` does not exist.
- `pnpm db:migrate --target moved` was run too, so that the id query covers a migrated database.
- Existing code (rule 14): no search; everything here is platform-specific.

Skipped: the live look at Neon's region name (no account in this environment); its line goes into docs/HUMAN_TODO.md with TS6BS16, as the brief says.

For HUMAN_TODO: (written by TS6BS16)
- Before the release that brings 3115, the operator runs on the hosted platform database, as the migrator: `select id from platform.databases where id !~ '^[a-z][a-z0-9_]{0,30}$'`. Expected: no row. A row it shows does not stop the migration, but every later update of that row fails.
- The first real `pnpm db:create --region na --host neon` confirms Neon's region id `aws-us-east-1`.
