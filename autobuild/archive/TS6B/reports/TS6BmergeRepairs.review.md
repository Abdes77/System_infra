# Independent review: the repairs after the merges of TS7B and main into TS6B

**Verdict: changes needed (R1).** Two of the five lowered suite timeouts are under 1.5 times a time this project has already measured. The test repairs are right: F1 is repaired, and no changed test passes with its guard gone. R2 to R5 do not block this commit; R2 has to be settled before the track lands.

Reviewed: commit 388c3709c, `git diff b069e2035 HEAD -- tools/accept/suites.json`, `autobuild/reports/TS6BmergeTS7B.md`, at e873f8321. No test, server or database was started, so "would fail" below is concluded from the code, not seen.

## Findings

### R1, medium, blocks: `test:replica` and `logs:slow` are under 1.5 times a measured time

`autobuild/CHAIN.md:273-278` asks for at least 1.5 times the measured wall time; orders 402 and 463 say the longest one. The new limits compare only with the run made here and the one reading in `docs/acceptance/suites.json`.

| Suite | Old, new | Longest measured time found, and where | 1.5 times | Holds |
| --- | --- | --- | --- | --- |
| `test:replica` (`tools/accept/suites.json:659`) | 120, 55 | 53 s, `autobuild/archive/TS9A/reports/TS9AMERGE.review.md:202`; 40.4 s, `docs/DECISIONS.md:7617`; 38.7 s, `TS9AS07.md:64` | 79.5 (60.6 with 40.4) | **no** |
| `logs:slow` (`:579`) | 45, 40 | 27.8 s, `docs/DECISIONS.md:4202`, the line that raised it from 30 to 45 for this reason | 41.7 | **no** |
| `access-delegation` (`:103`) | 110, 75 | 48.1 s, `docs/DECISIONS.md:10538` | 72.2 | yes |
| `workflow-permissions` (`:512`) | 90, 75 | 47.1 s, `docs/DECISIONS.md:11470` | 70.7 | yes |
| `registry` (`:665`) | 60, 40 | 24.0 s, `docs/acceptance/suites.json` | 36 | yes |

- Repair: `test:replica` 80 and `logs:slow` 42 (or back to 45). That adds 27 s and gives 12,621 of 12,600 s.
- Room inside the same change, each still at 1.5 times its longest time found: `access-delegation` 73, `workflow-permissions` 71, `registry` 36, `regions-guard` 83 (55 s), `regions-signup` 41 (27.2 s). Computed with `totalSeconds`: core 12,595 s, all 15,850 s.
- Correct `docs/DECISIONS.md:11470` and line 31 of the report with it.

The suites that orders 461 and 463 protect (`check:selftest` 70, `egress:attacks` 40) are untouched, as are `kpi:k1`, `kpi:k2`, `kpi:k1:selftest`, both caps and every `minPassed`.

### R2, medium, settle before landing: the same room is being given away twice

- Order 463 (22:57 UTC) said the keeper settles the budget with one table. The five limits were lowered in the merge of 23:40 UTC. Order 520, from this track, tells the keeper of two later suites but not of these five.
- Since then order 640 gives `test:replica` (120 to 52) and `access-delegation` (110 to 62) to pull request 220 and lists `workflow-permissions`, `registry` and `logs:slow` as free or promised to chain F. Order 638 puts the core at 12,600 of 12,600 s after pull request 138.
- `regions-guard` and `regions-signup` need 140 s (124 s at the least). At the next merge of main this room may be gone.
- Repair: say on the board which seconds TS6B takes. Also say there that `test:replica` was measured at 53 s, because order 640 calls 34.5 s the slowest run on any branch.

### R3, low: the measurements are not in the report

- `autobuild/CHAIN.md:277` wants them in the step report and in a DECISIONS line. `autobuild/reports/TS6BmergeTS7B.md:31` gives only the limits and "at least 1.5 times". The times measured here stand only in `docs/DECISIONS.md:11470`. `docs/acceptance/suites.json` keeps the older readings.
- No command or output supports 13.1, 47.1, 14.1, 47.1 and 26.2 s. Two suites have the same 47.1 s, which may be a copying slip. For `test:replica` and `registry` the values are close to the `Duration` vitest printed in the recorded runs (13.52 and 12.73 s), whose wall times were 34.5 and 24.0 s. They may therefore not be wall times.
- Repair: a table in the report with command, wall time and exit code; check those three points.

### R4, low: one test file has no case that proves its probe sees a tenant pool of `eu`

- `packages/server/test/regions/database-loops.test.ts:193` asks only for the queues of the `eu` run. All its `touched(db, 'eu')` equal `NOTHING` (lines 164, 208, 233, 257, 302, 328) depend on `madeByTenantDb`. If that stopped recognising pools, these lines would pass for nothing in this file.
- The gap is older than this commit: the option `types` had it too. It is caught elsewhere, by `packages/db/test/regions/guard.test.ts` and `packages/server/test/isolation/regions.test.ts:733`.
- Repair: `expect(touched(db, 'eu').asked).toBeGreaterThan(0)` after line 193, as line 210 has for `na`.

### R5, low: the evidence for F9 on main is not in the report

F9 is said to be red on main b069e2035 with no command or output. The claim itself holds (section 4). Repair: name the command and the failing line, as F11 does.

## 1. Repair of F1: right

- `packages/db/test/hosts/roles.test.ts:48-54` and `roles.slow.test.ts:192-197` take `erp_finder_import` out by name, require that `pnpm db:setup` still has it, and require that `DATABASE_ROLES` does not.
- `roles.test.ts` still compares the whole sorted list. A new role in `tools/db/lib.mjs`, a missing one, or `erp_finder_import` added to `DATABASE_ROLES` turns it red. The slow file checks one direction only, as before.
- `docs/contracts/tenancy.md` 1.10 grants the role nothing on a tenant database, so `DATABASE_ROLES` (`packages/db/src/hosts/roles.ts:36`) is right without it.

## 2. The region and isolation tests: each still fails with its guard broken

- Before main, `types` marked the pools of `newPool` (`packages/db/src/tenant-db.ts:211`) and, among tools and test helpers, `snapshot.ts` and `testing.ts`. `newPool` is still the only place in that file that makes a client, and all three callers (lines 224, 281, 297) use it. A pool opened past a removed region guard therefore goes through it and is recorded.
- `newPool` calls `postgres` directly, so its frame is the third of the stack, also after an `await`. A small node script with the same expression and file name gave true through `newPool` and false for another function of the same file. That was plain node, not vitest.
- `guard.test.ts`: without the guard, the cases expecting `WrongRegionError` fail by themselves, and `driver.made` is no longer empty. If the probe saw nothing, "reaches the databases its region serves", the exact list after an expired list, and the `toHaveLength(1)` cases would fail.
- `isolation/regions.test.ts`: `touched` for `na` counts every connection and does not use the probe. For `eu` it does, and `expectServed('eu')` needs more than 0 in the same file. The refusals are also checked by status, by body and by all statements asked (`beyondLookup`).
- `database-loops.test.ts`: a loop that reached the other region would also change `visits`, `expired()`, the queues or the jobs that ran. Those checks do not use the probe. See R4.
- `role-safety.test.ts` and `region-databases.test.ts` use the recorder without the flag, so nothing changed for them.
- In the diff no `expect` was removed except the one replaced in `roles.test.ts`. No skip, limit or timeout in a test changed.

## 3. Timeouts

See R1 to R3. Sums recomputed at the reviewed head: core 12,594 s, all 15,849 s, as reported.

## 4. Claims of the report

| Claim | Judgement |
| --- | --- |
| F8 not of the merge | Holds. The test and `tools/standby/pg-local.mjs` equal main's, and `rolesSql` makes every role of `tools/db/lib.mjs`, whose role list is main's. The report says openly that it was not seen on main. The suite `standby` is red until the list is repaired. |
| F9 not of the merge | Holds. The test equals main's, and so does `packages/db/src/dated-parts.ts`, which refuses the drop as `too_recent`. In `archive.ts`, the copy side, the branch changes only comments. It does change `archive-drop.ts`, but not how a month's age is judged. The ticks run on a clock moved ahead, the drop judges by the database's time. Order 542 reports the same test red on main. See R5. |
| F10 this track's, not of the merge | Holds by reading. The file is not on main and is the same blob as before both merges (484b13803). The template's name has no date in it, and `migrate` logs a line for a new part. It was not run on 484b13803, and the report does not say so. |
| F11 not of the merge | Holds. `id.test.ts`, `logs.test.ts` and `packages/db/src/id.ts` equal main's; `newId()` keeps its last time in the module and never goes back. Order 586 reports the same from another track. The merge can have changed which files share a worker, so it may have brought the fault to light. |
| "each at least 1.5 times the longer of the time measured here and the recorded one" | True as worded, but not the project's rule for two suites (R1). |
| "the cases that expect a tenant pool would then fail" | True for `guard.test.ts` and `isolation/regions.test.ts`, not for `database-loops.test.ts` (R4). |
| K1, K2 and `verify` over their limits, nothing raised | Stated openly, and the limits are unchanged. |

## Not checked

The run results in the report (exit codes, counts, times) were taken as written; no logs were available. The merges themselves were not reviewed again.
