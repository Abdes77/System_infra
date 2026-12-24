STATUS: DONE

# TVSP2S05e · The test databases: the split-mode cases that always fail, idle pools, old rows

`pnpm test:split` passes on a server with `max_connections = 100` and no refused connection. The proof on the final code is the gate's three shards, all exit 0. The last unsharded run (run 2) had one failure, described below, and was not repeated.

Machine: 4 CPUs, PostgreSQL 16.16, `show max_connections` 100, no file in `conf.d`, 3 test workers. The container restarted twice during the step. The first restart cut off a small check. The second cut off shard 3, which I ran again from its start. No reading below comes from a cut-off run.

Split cases: 2 tests repaired, 1 confirmed, no defect in the command or in `packages/db/online/` | `tools/money/test/default-entities.test.ts` and `packages/server/test/online/1415_money_default_entity.test.ts`: the tests were wrong. Both named the target `test` as fixed text, so under split the command and the runner opened `erp_test` while the tests' tenants were in the split databases. They now name the run's target, and `scratch()` of `packages/db/test/migrate/support.ts` takes that target (default `test`, so the migration tests are unchanged) | `packages/server/test/health/ready-route.test.ts`: TVSP2S03's repair holds, 22 of 22 pass under split, not touched | TVSP2S05b's `Failed:` lines name no other split-only failure | run 2 found one more, see "A third split failure"

Connections: before, split run 1, sampled every second: peak 92, 7 samples of 80 or more, 28 refusals in PostgreSQL's log, all at 01:11:52 to 01:11:53 | after, split run 2: peak 60, no sample of 80 or more, 0 refusals | after, the three shards: peak 73 in shards 1 and 2, 50 in shard 3, 0 refusals

Old rows: setup on a clean database 2.5, 2.5, 2.6 s with the clean-up and 2.5, 2.6, 2.5 s without it; the clean-up's own part is 19 to 26 ms | setup on a used split database 3.4 s, deleting 73,068 old rows and closing 3,616 tenants; without the clean-up the setup of run 1 took 4.1 s on a less used one | rows per table below

test:split: 1107.4 s, the three shards added (353.8 + 387.7 + 365.9), 57,755 passed, 41 skipped, 0 failed. Whole in one process: run 1 1155.1 s, all passed; run 2 1664.0 s, 1 failed (repaired since). Between runs 1 and 2 the container restarted, and the same files then took 1.45 times as long at the median, so I read the difference as the machine and not the change. I did not measure that separately.

Changed product files: packages/db/src/testing.ts (test helper, nothing outside tests imports it)
Changed sensitive files: packages/db/src/testing.ts, packages/db/test/isolation-probe.test.ts, packages/db/test/tenant/tenant-db.test.ts, packages/db/test/migrate/support.ts. All are test code; no source of tenant isolation, sign-in or permissions changed.

## Split cases

- Both tests now try every tenant database of the run. In the 1415 test, tenants take turns, so under split A is on `main` and B on `b`, and the helpers read each tenant on the database that holds it.
- "Nothing written twice" is still proved by the same assertions: rows and audit rows of A unchanged after the resumed run, one audit row each after a third run.
- "One tenant only" is new in the command's test: a second tenant of the same database must still have no entity.

## A third split failure

Run 2 failed one test: `tools/db/prune-test-tenants.test.ts` "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out at 120 s.

- Cause: with the real cutoffs (60 and 5 minutes closed) the test deleted every closed tenant that earlier runs had left. Before run 2 a setup had closed 3,616. In run 1 there were few and the test took 11.2 s.
- Repair: `deleteClosedTestTenants` takes `among`, a list of tenant ids it keeps to, and the test passes its own five. Cutoffs, assertions and the 120 s limit are the same. `among` can only narrow a deletion. The setup does not use it, so it still deletes the leftover.
- After: 4.9 s with 2,333 tenants just closed by the setup; the slowest test of the file was 3.3 s in the shards.

## Idle pools

- Cause: `packages/db/test/isolation-probe.test.ts` opens ten connections at once for each of three roles on both tenant databases, to look at every pooled connection, and left all 60 idle for 20 s. At the peak one worker held 63 of the 92.
- Repair: `closeTenantPool` of `@erp/db/testing`, called after each look. It is the driver's documented `sql.close()`: connections close once their queries finish and the pool stays usable. Also used in `packages/server-admin/test/fleet/isolation.test.ts`, which left 20 idle the same way. Every look still opens and reads ten connections.
- A new test in `packages/db/test/tenant/tenant-db.test.ts` proves it closes that one pool only and that the pool opens again.
- `packages/db/src/tenant-db.ts` is unchanged. Because the test side was enough, `pnpm db:setup` got no `max_connections` message.

## Old rows

`deleteOldTestRows` (`tools/db/prune-test-tenants.mjs`) runs last in the setup, after the tenant deletion.

- Cutoff: 60 minutes, on the server's clock. The longest run took 28 minutes.
- A row that names a tenant goes only when `platform.tenants` has no such tenant, whatever its status. Ticks also go when the tenant is closed: they are nearly all of the growth, and the product drops them itself after two to three hours.
- An account stays while it is a member anywhere or has a session younger than the cutoff.
- It works in batches of 20,000, with a 10 s limit for the setup, under the same delete lock and the unchanged guard. A table that fails is logged and the others go on.

Rows in the split databases (platform tables, and `feed.ticks` of `erp_test_tenant`):

| table | before run 1 | after run 1 | after the clean-up (*) | before run 2 | after run 2 |
| --- | --- | --- | --- | --- | --- |
| feed.ticks | 103,839 | 174,415 | 103,938 | 104,469 | 174,925 |
| jobs.due (cleaned before, 5 minutes) | 31,596 | 69,618 | 126 | 542 | 58,956 |
| auth.user | 2,354 | 6,294 | 5,531 | 5,549 | 5,218 |
| auth.member | 1,721 | 5,225 | 5,026 | 5,041 | 4,152 |
| auth.session | 1,328 | 3,539 | 3,328 | 3,346 | 2,694 |
| platform.staff_audit | 1,119 | 1,830 | 1,079 | 1,084 | 1,796 |
| auth.invitation | 700 | 1,308 | 1,088 | 1,103 | 1,079 |
| auth.account | 456 | 719 | 472 | 472 | 715 |
| staff.user | 229 | 362 | 226 | 229 | 364 |
| platform.signups | 166 | 352 | 230 | 231 | 329 |
| platform.billing_events | 120 | 240 | 124 | 125 | 246 |

(*) Counted after two setups and two short runs of three test files, so a few rows are those files' own. What stays is younger than 60 minutes or belongs to a tenant that is still there; tenants go two hours after they were made, as before. So after several runs in a row within an hour the ticks still reach 150,000 to 225,000, but they no longer grow without end.

Left alone: `platform.plans`, `plan_features`, `features`, `templates`, `template_versions` (they have no time of writing and migrations fill some of them; up to 130 rows a run) and `platform.fx_rates` (150 to 180 rows, did not grow in run 2).

## Done when

- Report lines: `node autobuild/checks/report-lines.mjs TVSP2S05e …` was run on this file right after writing it.
- `node autobuild/checks/step-files.mjs TVSP2S05e <the six files>`: `step-files ok: 14 files, 182 tests (0 skipped) in 27.7 s, ordinary mode`; with `--split`: `step-files ok: 14 files, 182 tests (0 skipped) in 38.3 s, split mode`.
- `pnpm test:split`: shard 1 21,433 passed, 353.8 s, exit 0; shard 2 17,410 passed, 387.7 s, exit 0; shard 3 18,912 passed, 365.9 s, exit 0 (960 s each allowed).
- `node tools/verify.mjs --only typecheck` ok in 37.0 s (every task forced), `--only lint` ok in 3.9 s, `--only check` ok in 73.9 s.
- K1/K2: `sensitive-k ok: K1 and K2 at target, coverage not below the measured one`.
- `guards ok`, `loosening ok: … flags 0 -> 0`, `scripts ok`.
- No process of the setup outlives a run: no vitest, tsx or census process was left. `clean-db` last: `erp_test rebuilt in 2.8 s; tenants 0`.
- Clean-up covered in `tools/db/prune-test-tenants.test.ts` and `global-setup.test.ts`: an old row goes in every table; a young one, one of a living tenant, one of an account in use and one behind a URL that is not local stay; batches, time limit and lock.

Deviations:
- Three passes over the split suite instead of one or two: run 1 (before the pool repair), run 2 (after it) and the three shards, because run 2 failed one test and the final code needed a proof.
- `count.mjs --compare` on the three split reports names one test as lost: `definer-functions.test.ts` "… tenant database main (erp_test)". Its title holds the database's name, which differs under split. The baseline is of the ordinary mode, where `step-files.mjs` found none of the names it checked gone.
- Whole `pnpm verify` was not run: the plan has `skip_verify` for this step, and the parts above were run instead.
- Changed outside "Owns", to wire the repair in: `packages/server/test/online/support.ts`, `packages/db/test/migrate/support.ts`, `packages/db/test/isolation-probe.test.ts`, `packages/db/test/tenant/tenant-db.test.ts`, `packages/server-admin/test/fleet/isolation.test.ts`.
- No search for existing code (rule 14): platform-specific test upkeep.

Skipped: none

For the chain session: (1) No change of `tenant-db.ts` is needed for split: peak 60 to 73 of 97 ordinary slots with three workers. A fourth worker (TVSP2S06) could add up to about 25 and should be sampled again. (2) Two databases of killed restore runs, `erp_rstrun_293724a69801_p` (187 MB) and `erp_rstrun_de061159906c_p` (209 MB), were there before this step and no setup removes them; I left them. (3) Tenants still pile up for two hours when the suite runs again and again (`SETUP_DELETE`, unchanged). (4) For TVSP2S08: `docs/HOWTO.md` and `docs/ARCHITECTURE.md` describe the tenant deletion of the setup but not the old rows.
