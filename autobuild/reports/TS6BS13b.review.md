No changes needed.

Reviewed: 5e6b4e11e..8e1e63b3e against the brief. Nothing was edited, so `pnpm verify` was not run again (the brief asks it only of a reviewer who changed something); the builder's report says exit 0 in 2441 s, and the gate below accepts that.

## The brief's questions

- **Another way for an unknown region into the registry?** Not by a command or by staff. `addDatabase` is the only insert into `platform.databases` in product code; `pnpm db:databases add`, `createDatabase` and tools/db/regions-target.mjs go through it. The staff procedures only update rows, never the region, and 3111 fixes the region of a row. What is left is SQL by hand (the migrator, or `erp_admin`, which holds the insert right) and test helpers. As the brief decides, an old `preparing` row keeps its region and `createDatabase` goes on with it.
- **Does the TS7B-F3 case fail without the registry's databases?** Yes. I took them out of `ownerTargets` for one run: the case was red at the assertion of the `NO_CREDENTIAL` line. The file was put back.
- **Does 3115 stop an ordinary update of a row that is held?** Not here: no id breaks the pattern in `erp_dev`, `erp_test`, `erp_multi_platform`, `erp_moved_platform` or `erp_reg_platform`. The hosted database was not looked at; the operator's query is in the builder's report.

## Also read

- `isServed`: a regional deployment answers false before the row is asked; the control plane leaves out a retired database of another region and keeps an id without a row, also before `database_region` exists. A failed read goes to `listFailed` and `servedByMemory`, as before.
- The refusal and the warning: `to_regclass` comes first, so a transaction survives; neither sentence repeats a typed region. The warning's condition is the one `regions:set` uses to open a region.
- `OPENING_WAITS_FOR`: TS6B-F6 and TS6B-F7 are the findings the comment describes; TS6C is not in `origin/main`.
- No frozen contract file and no protected path is changed; no assertion is weakened beyond the one item 1 names. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Observations, not changed

- `set` reads the regions again after its change. If the connection is lost exactly there, the command prints "updated" and then ends with exit 1, although the change was made. Rare, and the output shows both.
- The builder's table lists 5 rows of unknown regions in `erp_test`. When I looked, before the gate run, there were none in the five databases above. The source it names (packages/server-admin/test/tenants/list.test.ts) does write such rows; I did not look into why they were gone.

## Commands run (`NEON_API_KEY` unset), all exit 0

- `ts6b-checks.mjs regions TS6BS13b` and `frozen`: ok.
- `pnpm db:migrate` twice, then `--target multi --all`: 0 files applied (3115 was already there).
- `ts6b-checks.mjs gate TS6BS13b …`: 610 tests of 40 files passed, none skipped; typecheck, lint and check passed.
- `ts6b-checks.mjs tests …` (second list): 85 tests of 7 files passed, none skipped.
- `pnpm kpi:k1 --gate`: 3873 cases, 0 leaks, 0 failed. I did not measure its seconds.
