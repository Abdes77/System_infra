# TBLK2S10 · Speed

## Outcome

It is measured, on a million rows and among five thousand customers, that a page of a view is quick, the first and the thousandth, and that nothing counts. Anyone can measure it again with one command.

## Read

- autobuild/SPEC.md "KPIs of this track"; docs/design/part-60.md section 9
- tools/perf/{model,fleet-seed,portal-list-run}.ts, tools/perf/portal-list.mjs, tools/kpi/lib.mjs, tools/kpi/k3.mjs (`logRow`, `stepTag`), tools/kpi/fleet.mjs (`CLEANUP_SQL`, `cleanup`, `stop`: how the fleet goes away again), tools/perf/test/ (how the tools are tested)
- packages/db/migrations/tenant/1121_audit_log_v2.sql and 1123_dated_parts.sql (the parts go by the time in the id); packages/db/src/dated-parts.ts, `from`, and tools/db/parts.mjs; packages/server/src/module-views/sql.ts; packages/server-admin/src/module-views

## Owns

- tools/perf/module-views.mjs, tools/perf/module-views-run.ts, tools/perf/test/module-views.test.ts (all new)

### Added after TBLK2S03

- A filter by time starts in the index at its time. For a customer with rows in the old `tenant.audit_log` every page reads and sorts all of those, as `audit.list` does today: measure the new log, and say so in the report.

### Added after TBLK2S04

- `members.all` reads all members again for every page, as its twin does. It is no part of KB2; say so in the report.

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.

## Do not change

- packages/**, apps/**, tools/accept/**, vitest.config.ts, every other tool; autobuild/kpi.json and docs/KPI_LOG.md except by the command; TBLK1* files, tblk1.sh, tblk2.sh. If a target is missed, do not tune the data or the number of readings: report `STATUS: BLOCKED` with the statement and its plan.

## Interfaces

`node tools/perf/module-views.mjs [--gate] [--keep]` on database `erp_perf` (made and migrated as `perf:fleet-seed` does):

1. **The past months first.** A new `erp_perf` has parts from this month on; without earlier ones two years of rows would lie in the default part and the reading would be of one heap. So before the first row: `pnpm db:parts --target perf --from <the first day of the month 24 months ago>` (the owner's run, `from` of `maintainDatedParts`). After the seeding the tool counts what lies in the default part of the audit log: 0, or it stops and records nothing.
2. **Data that stays**, made once, found again by a marker: a customer `perf-views` with 1,000,000 rows in the audit log over two years, ids from `newId`'s layout at their own times so that they fall into the real parts, 200 actors, 40 actions. Then `analyze`. No row, marker or setting of K3's data set in the same database is touched. Say how long the seeding took; it is no part of the reading.
3. **The fleet, for this run only**: `pnpm perf:fleet-seed --tenants 5000`, 200 log rows for each of 200 of them, `analyze`. It is removed again with `CLEANUP_SQL` of tools/kpi/fleet.mjs before the seeding, at the end in a `finally`, and on SIGTERM and SIGINT, as `kpi:fleet` does; then `analyze` once more. K3 is read in the same database among 1,000 customers and would otherwise be another reading. The tool says at its end how many `fleet-%` tenants are left; not 0 is exit 1.
4. **One reader**, 1,000,000 rows: `audit.entries` with 25 rows, first page and 1,000th page (reached by walking the cursors once, before the clock), default order and with a filter by actor; 200 readings each after 20 that do not count; p95 at most 150 ms.
5. **25 readers at once** over the customers of the 5,000, and for staff `tenants.all` over all 5,000 in both orders, first and last page: at least 1,000 readings; p95 at most 250 ms.
6. **No count**: every statement of the run is recorded; one with `count(` or `offset` is a miss.

The handler is called through the server's router as a signed-in person, so rights are part of the time; no HTTP. The reading ends in about a minute after the seeding; if a steady p95 needs longer (three runs within 20 % of each other), take the time and say so. `--gate`: exit 1 on a miss; without it, 0 when measured. One line `KB2_RESULT {json}`, one row in docs/KPI_LOG.md, `KB2` in autobuild/kpi.json through `record` as other tools do. Nothing else may run beside it.

## Done when

- `node tools/perf/module-views.mjs --gate` exits 0 twice in a row; both lines in the report, with the seeding's seconds, the size of `erp_perf` and `KB2:` at the first column
- module-views.test.ts: the reading of a result, a miss, a broken result (no exit 0), the marker; without a database, under a second
- a second start does not make the million rows again; `--gate` on an empty database seeds and measures by itself
- after a run, after one that failed and after one stopped by SIGTERM: no `fleet-%` tenant, `platform.tenants` and the customers of K3 as before; the report has the count before and after
- no file of packages or apps is changed

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test tools/perf`
- `bash autobuild/steps/tblk2.sh run kb2 'node tools/perf/module-views.mjs --gate'` alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S13 (order 1214): it comes after the review of TBLK2S13, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Is it the real path (router, rights, view) and not a statement of the tool? Do the rows lie in the parts of their months, and none in the default part? Is the fleet gone after a run you stop halfway? Would a page that counts, or one that reads the whole log, be found? Try it.
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- A place for KB2 in tools/accept/suites.json: its budget is full, and the track's own acceptance runs it.
