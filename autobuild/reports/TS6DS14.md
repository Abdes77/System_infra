STATUS: DONE

# TS6DS14: the move from end to end, the engine and its commands

Second brief of the step (the first is `TS6DS14a.md`), on 31 December 2026 (UTC). The full verify was not run here: the coordinator runs it for both briefs.

## The points

| Point | Tried | Found | Repair and test |
| --- | --- | --- | --- |
| 1 `cross_region` | tenants with and without files, all pairs of `eu`, `na`, `ca`; at the schedule (staff and command), `drain`, start, resumed runs, in the window | a tenant without files could go to a region that another deployment serves | refused everywhere (`move-rules.ts`: `filesDecideMove`, `crossRegionRefusal`; `copy/hooks.ts`; `tools/db/move.mjs`; `procedures/moves.ts`). Red before in `hooks`, `schedule`, `moves` and `tools/db/test/move.test.ts`. New whole move `na` to `ca` in `switch.test.ts` |
| 2 writers as migrator | every place that opens a tenant as the migrator, by a scan of the sources | two commands without a guard; a migration that changes rows could be undone on the target | table below |
| 3 the engine | the list below | nothing further to repair, except one low answer | `away.test.ts` (new) and the tests named below |
| 4 standby switch | a move found `read_only` with a saved place above and below this server's numbers, epoch not raised | holds: `feed:reset --all` refuses it and exits 1, the run ends `switched`, both sides equal, epoch raised, then `feed:reset --all` exits 0 | `away.test.ts`, no code changed |
| 5 cost of the window | one table at a time, no parallel workers of PostgreSQL | the patch of `window-cost.md` holds in the full run | `window.ts` (`WINDOW_LANES` 1), `verify.ts` (`NO_WORKERS`), `plan.ts`; the others' answers in KDB7's line (`tools/kpi/move.mjs`), with cases |
| 6 the rest | K1's fingerprint; threat model | `platform.tenant_moves` is still in it | `docs/THREAT_MODEL.md` HM-5 to HM-8 |
| S6 of the review of 14a | the end of a move against the claim of an archive run | **does not hold**, see below | two cases in `archive-beside-move.test.ts`, one comment in `archive-moves.ts` |

"Red before" means: the changed source files were put back to the merge 1a2f367b8a and the new tests run on them, 38 failed. With the repairs all pass.

### Readings of point 5 (1,000,000 records)

| | Before (`window-cost.md`, TS6DS13b) | Now |
| --- | --- | --- |
| Other tenants during the window, median / slowest | 6,755 / 10,469 ms (comparison only) | **14 / 179 ms** of 1,652 answers |
| Other tenants outside it | not printed | 14 / 450 ms of 38,026 answers, 60 requests a second |
| The moving tenant is read-only | 27.2 s | **41.3 s** of at most 300 s (last round 3.4 s, comparison 37.8 s) |
| Announced | about 1 min | about 2 min |

The moving tenant pays for it: it cannot save for 14 s longer. Every row and column is still compared, on both sides, in the window; hash, repairs and limits are
unchanged. Not measured: a database server on a machine of its own.

### Point 2: every writer beside a move

| Writer | `copying` | `read_only`, `verifying` | `switching` | `switched` |
| --- | --- | --- | --- | --- |
| `tools/config/storage.ts --to-*` (**guard new**) | refused, exit 1, the others go on | refused | refused | writes where the tenant lives now |
| `tools/money/default-entities.ts --tenant` (**guard new**) | writes; the copy takes it along | refused, exit 1 | refused | writes where it lives now |
| `pnpm feed:reset`, `pnpm portal:end-links` | write | refused | refused | write in the new database |
| `pnpm db:logs switch`, `pnpm db:storage revert` | refused | refused | refused | write in the new database |
| `pnpm db:online`, all steps | does not start | keeps the window from opening while it runs; does not start | does not start | runs |
| `pnpm db:migrate` (**kept out of a window, new**) | runs; the preflight compares the migrations of both sides | waits for the window; a window does not open while it runs (`migration_running`) | nothing is copied any more, so it may run | runs |
| generated tables, hourly | ask for moves themselves, under the lock of the migrations | the same | the same | the same |
| `pnpm db:parts` (daily) | waits for the move | waits | waits | waits, or goes on when the cleaning waits for its run |
| restore as `erp_admin` | its swap is refused, `move_open` (by reading; `move-exclusion.test.ts`) | the same | the same | the same, until the old copy is gone and the switch has settled |
| deletion with its purge as `erp_admin` | a new one is refused, `move_open`; one already asked for asks the move to end and waits | the same | the same, waits | has the old copy removed first, then empties the database the tenant lives in |
| `setRecordStorage` | no command, only `tools/perf/writes.ts` on a local database | | | |
| `pnpm standby:*` | writes on a standby only | | | |

- New `tools/db/test/migrator-writers.test.ts` reads the sources and fails for a file that opens a tenant as the migrator without guard or listed reason, also for one more
  place in a listed file and for a planted one. Limit: it knows the ways to open a tenant by name; a new helper with another name needs a line there.
- **A tenant moved meanwhile**: the new guards look the database up under the lock. The case with a tenant that moved between the listing and its turn was red before.
  `feed:reset`, `db:logs`, `db:storage` and `end-links` do the same, by reading; `db:online` keeps moves out for its whole run.
- **A migration in the window**: with a migration that changes rows and reaches the target first, the repair of the window wrote the old row back. Shown on the old `window.ts`, green now.
  No tenant migration in the repository changes tenant rows outside a function body (checked by a script over all files), so no such file has run yet.

### Point 3, line by line

| Looked for | Result |
| --- | --- |
| statement before the tenant is set, replica mode, statements from data | holds by reading: `readTenant` and `writeTenant` only, replica mode in `writeTenant` only, names through `quoteIdent` |
| state table with platform, source or target away | `away.test.ts`: each state with each side away, the platform cut before nine points; `switch.test.ts`. No other end than the table's |
| two operators; two moves on one pair | `runner.test.ts`; two windows at once: new case in `window.test.ts` |
| move and `pnpm db:migrate` | repaired, above |
| new release between copy and window; table added while copying | `migrations_differ`, `policy_missing` in `window.test.ts`; the comparison reads the catalog anew |
| changed credential, disabled row, workers that stop serving | `runner.test.ts`, `switch.test.ts` |
| stale process between the switch and the source's `moved` | the source is `read_only`: equal reads, no write (by reading) |
| notices by region, `na` and `ca` | the whole move `na` to `ca`: due for `na` alone, told, switched |
| pool that ends under a worker; sleeping database; reporting copy hours behind | `endPool` gives the limit of the process, at least 5 s (by reading); `runner.test.ts`; `reporting_behind` until `window_missed` |
| every way into `copying` and `read_only` | confirmed by a search for updates of `tenant_moves`: only `setState`. The others write `scheduled`, `aborted`, times, notes, `cursor` |
| new time while the window opens | holds: `window_changed` |
| low: `moves.schedule` of a tenant in its own window between `na` and `ca` | answered 500; repaired, answers `open_move` and does not look into the tenant (`moves.test.ts`) |
| low: `run --watch` and a scheduled move of a closed tenant | left: it is given up at its lead time, not before; nothing was copied |

A move found in `switching` does not call its `beforeSwitch` hooks again. That is an earlier decision and stays.

### S6: does not hold

`updated_at` of an ended move is the time its statement began, and that can be before a claim that its commit follows. It has no effect: a move stores `done` or `aborted` after its last
row is gone, in one statement outside any transaction, so a run claimed later counts none of those rows. Case one holds that statement on a row lock, claims and drops
meanwhile, and gets `dropped`. Case two finds no open platform transaction at any step of a cleaning or an abort; it is red when the cleaning is put into one.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| engine and commands | `pnpm test packages/db/test/copy … packages/server/test/regions` | exit 0, 116 files, 2,933 tests, before the two cases of S6 and a comment in `archive-moves.ts`; `archive-beside-move.test.ts` alone after them: exit 0, 32 tests |
| application | `pnpm test packages/jobs … packages/server-admin/test/experiments/tick.test.ts` | exit 0, 298 files passed and 1 skipped, 6,909 tests passed and 3 skipped; this step adds no skip |
| reviewed lists | `pnpm test packages/db/test/write-path … packages/api-contract-admin/test/contract.test.ts` | exit 0, 80 files, 3,092 tests |
| isolation | `pnpm kpi:k1 --gate` | exit 0, 0 leaks in 4,950 cases; 164 of 164 tables, 361 of 361 procedures, 84 of 84 jobs |
| the move | `KDB_STEP=TS6DS14 pnpm kpi:move --gate --log`, 1,000,000 records, once, detached, nothing beside it | exit 0 |
| KDB5 | `node tools/checks/kpi-log.mjs KDB5` exit 0 | 0 differing of 9,038,228 rows; other tenants 0 of 410; 17,638 stored writes, 0 lost, 0 wrong; 248 refused, 0 there |
| KDB6 | the same, exit 0 | read-only for 41.3 s |
| KDB7 | the same, exit 0 | 0 failed of 39,678 requests of the others; moving tenant 0 of 13,888 reads and 0 of 5,952 writes; answers inside the window in the line |
| `eu` to `na` or `ca` without files | tests of point 1 | refused at the schedule, by `drain`, at the preflight with nothing written to the target, and in the window with the source `active` again |
| frozen | `node tools/checks/frozen.mjs`, `… --reviewed` | exit 0, exit 0 |
| typecheck, lint, check | `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |

Before it, `pnpm kpi:move --gate --records 20000`: exit 0, window 1.2 s, others 25 / 114 ms inside; `autobuild/kpi.json` was put back after it.

**Red, not this track's:** `packages/server-admin/test/lifecycle/archive.slow.test.ts` (run with `ERP_SLOW_TESTS=1`; not in a normal run), 2 of 5 cases, `too_recent`. Owner: track
T11F (ef63492382, T11FS09). Its clock runs hours ahead, so on the last day of a month its ticks lie in the next month and archive one the owner's drop still refuses. The file was not touched.

## Deviations:

- The tests of the two new guards are files of their own, `tools/config/test/storage-moves.test.ts` and `tools/money/test/default-entities-moves.test.ts`: they need scratch databases with moves, which
  the files named in the brief do not have.
- `pnpm db:migrate` waits for an open window, and a window for a migration. The brief asked for a proof first; the proof was red, so it is repaired. New code `migration_running` (`alert-rules.ts`).
- `NO_WORKERS` for the timed sample and the comparison: part of the tried change, so that PostgreSQL does not add processes to one lane.

## For TS6DS16 (documents this step may not change)

- Part 30: 2.21 "Cross-region" (about 570), 2.23 (about 603), section 10 (about 1275 to 1282): no tenant moves to a region that another deployment serves, with or without files. Part 30, 2.21, 2.22: one table at a time in
  the window.
- Part 31, 2.31 (about 744 to 749): the hook of TS7F with `crossRegion` lifts that rule.
- Runbook: `pnpm db:migrate` waits while a tenant is in its window; at a switch to the standby with a tenant in its window, end the move, then `--resume`.

## Skipped:

None. Nothing ran against a hosted database.

## Existing code (rule 14)

Nothing here is generic: the work is the platform's own engine, guards and tests. No search was made and nothing was added or copied.

## Repairs of the review

The review approved the step with four SHOULD items. Each was checked by reading before its repair, and all four hold. They were run later, see "The joined tree". When they were written: the databases were in use, so no test, typecheck, lint, format or
check was run on these repairs. Only the scan of S1 was called, in plain node without a test runner: the list agrees with the 4,204 source files, and every row counts as written.

| Item | Repair | Test |
| --- | --- | --- |
| S1 the source scan | it also counts `tenantUrlOf('migrator'`, `setDbRole('migrator'`, the name `MIGRATOR_TENANT_DATABASE_URL`, and a role in a variable in a file that has the word `'migrator'`. Four files are new on the list and four counts rose, each after a look: none writes a tenant without a guard | `tools/db/test/migrator-writers.test.ts`: the four planted rows, six more |
| S2 `moves.schedule` | when it did not look for files because of an open move, and that move ended before the transaction, nothing is scheduled: the transaction goes back with `open_move`, and the next call looks | `packages/server-admin/test/moves.test.ts`, "whose open move ends while the schedule waits" |
| S3 the region rule | the engine puts it before whatever hooks a run is given (`hooksOf`, `copy/hooks.ts`) | `packages/db/test/copy/hooks.test.ts`, "given its own hooks": no hook, one, and the registered list handed over; at the start and in a window left open; a given hook with `crossRegion` lifts it |
| S4 `pnpm db:migrate` behind a window | its log names the move it waits for. While it waits no new window opens in that database (`migration_running`, tried again after a minute), so it waits only for windows that are open already. The hourly generated phase does the same | `packages/db/test/copy/window.test.ts`, "before a migration that waits" (both kinds), "killed while it waits", and the message in the first case of that group |

- **S4, no deadlock:** the waiting run holds one lock more, in its own session. It and the window only try their locks and never wait inside a statement. A window that is open does not ask for the second lock again, and
  one that a dead run left open goes on without it. A killed migration leaves nothing: the server ends its session, and both locks with it.
- **S4, what stays:** a runner whose machine is gone without closing its connections keeps the lock until the server notices. For TS6DS16, in the runbook: the log of `pnpm db:migrate` names the move; when no
  runner works on it (`pnpm db:move list --open`), end the backend whose `application_name` in `pg_stat_activity` is `erp-move:<move>`.
- **S1, what stays:** the scan does not see an address or a role that another file hands over, nor whether each write of a guarded file is inside the guard. The head of the test says so.
- `packages/db/src/copy/window.ts` and `move.ts` changed after the reading at 1,000,000 records: one lock statement before the window and the order of the hooks, nothing in the copy or the comparison. The brief asks for that reading after the last
  change there, so it has to be taken again.

## The joined tree

Both parts with their repairs, and main up to 76bcacd23a (reports `TS6D-merge-main-8.md`, `-9.md`). Main's `packages/db/src/repair-5984.ts` takes the migration lock through `withMigrationLock`.

| Item | Result |
| --- | --- |
| repairs of 14b, migrations | `pnpm test packages/db/test/migrate packages/db/test/copy/window.test.ts`: exit 0, 13 files, 153 tests |
| whole suite in parts, slow lifecycle suites, contracts, K1 | `TS6D-merge-main-9.md` |
| K1 again on 1bc44a173a | `pnpm kpi:k1 --gate --log`: exit 0 |
| the move again, 1,000,000 records, on 1bc44a173a | `KDB_STEP=TS6DS14 pnpm kpi:move --gate --log`: exit 0 |
| KDB5 | 0 differing of 9,037,667 rows; other tenants 0 of 422; 17,381 stored writes, 0 lost, 0 wrong; 247 refused, 0 there |
| KDB6 | read-only for 41.2 s of at most 300 s |
| KDB7 | 0 failed of 39,106 requests of the others; inside the window median 14 ms, slowest 302 ms of 1,652 answers; moving tenant 0 of 13,688 reads and 0 of 5,866 writes failed |
| red without its guard | take-over of a deletion at its line (2 rows), a late row handed on twice, the second question of the drop of a month: each exit 1, as wanted |

GitHub's run 53061867617 on 1bc44a173a: 12 of 14 test, static and browser jobs green, two red by the time limit of three cases. Cause, and what was done: `autobuild/FINDINGS.md`, TS6D-F4.

Full `pnpm verify` on a60780c5d7, 1 January 2027, to its end in 4,055 s: typecheck, lint, check and 3,953 test files passed (42 skipped), 178,314 tests passed (92 skipped). The first try on 56ce363388 ended at lint after two minutes: one test was not formatted.

The gate judges the plan entry as it was issued: the stricter one (acc34cc5bd) was committed 49 seconds after the issue, and the gate does not take a plan changed inside a step. Its checks were run by hand on a60780c5d7, each exit 0; its two longer test lists are in the full verify.

Verify: exit 0
