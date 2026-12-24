# Keeper repairs 3: independent review

Reviewed in four steps, each by reading the diff and by my own runs:

1. `615c860cc..bc5ebbafe`: the two repairs of the tenant restore.
2. `bc5ebbafe..07d12ce81`: the chain of restores over the API, the lock order, who sees `versions`.
3. `07d12ce81..0d667b6e8`: rows deleted for good; test helpers that read both audit tables.
4. `0d667b6e8..ed9a3937e`: the swap waits 500 ms at a time; one record table raised; more tests.
5. `ed9a3937e..900f240ed`: only the wait for the records lock is tried again; three tests for it;
   `after-restore.test.ts` no longer makes its tenant look older.

The reviewer did not see the work. Steps 3 to 5 answer findings of this review; I checked each
answer again by a run and by planted faults.

## Verdict

**Approved at 900f240ed.** No finding marked must is open. One should is open by decision (S3).
S1 and S2 are repaired in 900f240ed.

At bc5ebbafe the verdict was "not approved": one must (M1). It is repaired in 0d667b6e8 and I
could not find another way for a version to come back with other content, except the cases the
report now names itself (N3, N12).

The two aims, at 900f240ed:

1. After a restore and after its undo, a record comes back above every version it had. Checked
   for records in both layouts and both log tables, for a chain of five restores, and for the three
   tables whose rows are deleted for good. One number per table is used; no range is burned. The
   audit entry names the number.
2. What is set aside, kept or deleted follows what the snapshot holds, not the begin time. The
   swap and its preview use the same function. Checked by the planted faults P7 to P12.

## Findings at ed9a3937e, and their state at 900f240ed

### S1 (should): the swap's wait and retry has no test. Repaired in 900f240ed

- State at 900f240ed: three cases in `swap.test.ts` under "a write of the tenant under way when
  the swap wants the records lock": a write that saves again inside itself, a write that does not
  end (`swap_busy`, then resumed to `done`), and a hook that is refused a lock (the run fails at
  once, and the hook sees a lock timeout of 0). My plant R2 (the swap counts as holding the lock
  before it has it, so a lock timeout is not tried again) fails the first two. The third pins the
  timeout set back to 0 (by reading; the old plant Q4 was not run again).
- As found at ed9a3937e:
- Where: `packages/server-admin/src/restore/swap.ts` lines 462 to 464 (the lock timeout around
  `LOCK_WRITERS`) and lines 562 to 585 (`swapOnce`).
- How it fails: three planted faults leave every test green (table below, Q4, Q5, Q6): the lock
  timeout not set back to 0, no retry at all (a write under way for 500 ms ends the run `failed`),
  and a wait without limit (the state before the repair). No test names `swap_busy`.
- Evidence that the code is right today (my own runs, not in the tree): a save begun while the
  swap waits for an earlier write is accepted after 394 ms (before: 5,007 ms and an error). A
  write that saves again inside its own transaction, as an event handler does, is accepted after
  465 ms; the outer write commits and the swap ends `done`. The swap got the lock after a writer
  that stayed for more than three seconds, so it did try again.
- Wanted: one case with a writer that stays longer than 500 ms and a later save that is answered
  meanwhile, and one that ends `swap_busy`.

### S2 (should): the retry takes every error with the code 55P03 for the lock wait. Repaired in 900f240ed

- State at 900f240ed: `swapOnce` tries again only while the records lock is not yet held
  (`held`, set by `locked()` right after `LOCK_WRITERS`). A 55P03 later on ends the run `failed`
  with nothing changed. My plant R1 (the condition `held` taken out) fails "a lock a hook is not
  granted ends the run at once" and one later case of the file.
- As found at ed9a3937e:
- Where: `swap.ts` line 580. The whole change is tried again on that code, wherever it came from.
- How it fails: 55P03 is also the code of `nowait` and of any lock timeout set by a later step.
  A replay hook or a later statement that fails so every time makes each call run the whole swap
  20 times (lock, rows replaced, rolled back) and end `swap_busy`. The run then stays `swapping`
  and is resumed, again 20 times, without end. Nothing live changes, but the tenant's writes are
  held 20 times per call and the real cause is hidden behind "busy".
- Evidence (my own run): a hook whose `run` throws an error with that code. First call: 8,968 ms,
  20 tries, "swap_busy". Second call: 40 tries. The run: `swapping`, no error code.
- Nothing in main does this today: the swap uses no `nowait`, and the timeout is set back to 0.
  Hooks of other parts are yet to come (KR3-11, part 54).
- Wanted: try again only while the records lock is not yet held (a flag set after line 463).

### S3 (should, open by decision): a save that waits longer than its own limit reads an internal error

- Where: `packages/server/src/middleware/procedure-errors.ts`; KR3-14; the new line in
  `autobuild/FINDINGS.md` gives it to the owner of the API's error answers.
- What stays after step 4: only a save that meets a swap that already holds the lock. It waits for
  the swap itself. If that takes longer than 5 s (30 s in a worker), the client reads 500
  `INTERNAL_SERVER_ERROR` and the error is reported; nothing is saved. My run with a swap held
  open: 5,005 ms, `TRANSACTION_TIMEOUT`; with the workers' limit 10,003 ms, error 57014.
- The swap of 20,000 records takes about 1.4 s by the report (not measured by me). A swap resumed
  by command has no limit, so a very large tenant can pass 5 s. RUNBOOK says so now.
- I agree that it is not a fault of the restore alone. It should not be forgotten: an answer that
  asks the client to try again is the right one.

### Notes

- N1: KR3-12 (the undo point from the clock, not from the begin time) still has no test (Q3 stays
  green). After step 4 a try begins at most about half a second before it has the lock, so the two
  times differ by less than a second. The effect of the fault is now small.
- N2: a change saved in the one to two seconds before the swap had the lock is lost to an undo.
  KR3-12 narrows this; it does not close it.
- N3: a website source removed before 0d667b6e8 has no version in its audit entry
  (`packages/server/src/knowledge/sources.ts` line 311 writes it from now on). If such a source is
  brought back by a restore, its version can be one it had before. The report names it.
- N4: the list `REMOVALS` (`versions.ts` line 30) is kept true by a test that searches
  `packages/*/src` for `delete from tenant.<table>`. A delete written with a built table name, or
  in a migration, would not be seen. I searched for those too: only the purge of a whole tenant
  and the restore itself delete from these tables. No foreign key cascades onto them.
- N5: `knowledge_playbook_overrides.version` is checked by no save (`setOverride` takes no
  expected version), so a version met again there harms nobody.
- N6: raising without the tenant condition is caught by no test and has no effect: the tables
  have forced row security and the admin role cannot bypass it (checked in the catalog).
- N7: "not raised: guard tables" cannot be tested today: none of the three guard tables has a
  column `version`. The reasoning is right. A restore over a change of a guard table is refused.
- N8: the swap needs the snapshot (`eventsAtPoint`). A run that waits in `needs_command` after
  its snapshot was removed ends `failed` at the resume, with nothing changed.
- N9: the place reserved for the lock `erp.restore:<tenant>` is between the run's lock and the
  exclusive records lock. That is safe only while every other taker of that lock merely tries it,
  as KR3-13 says of part 54. A writer of an app role that waited for it inside its transaction
  would hold the records lock shared and could not be passed. The swap's 500 ms limit ends such a
  circle on the swap's side only if the reserved lock is also taken with a limit.
- N10: `before` of a replay hook "only reads" by comment only. No hook is registered in main.
- N11: `after-restore.test.ts` failed once of four runs at 07d12ce81: beside `audit.test.ts` in a
  second process, a record answered 404 right after a capture. The builder's answer in 900f240ed:
  the test set its tenant's `created_at` back 10 minutes, and the global setup of any other test
  process closes active tenants older than 5 minutes (`tools/db/prune-test-tenants.mjs`). Both
  facts are true (read), and a tenant closed in the middle of the test fits what I saw: the file
  passed until one moment and every call after it failed. One thing does not fit by itself: the
  setup of the `audit.test.ts` process that ran beside it reported "closed 0", and it ended before
  the tenant was made. So that process did not close it; a third test process that began then
  would have, and another run was on the machine at times that day. I take the explanation as
  likely, not as proven. The test no longer sets the date back; it passed once at 900f240ed. The
  other restore tests still set theirs back 10 minutes, so they stay open to a second test
  process, as before this work.
- N12: the residual risk of the report is real and now said in KR3-2: a settings row with a
  fixed key (`module_settings`, `schedule_settings`, `inbox_settings`) that a restore removed and
  somebody makes again starts at version 1. Low, as the report says.
- N13: the isolation gate `kpi:k1` that ran before my runs ended red with two cases of
  `packages/server/test/isolation/reports.test.ts` (a timeout and one assertion). Not about the
  restore. I did not look further.

## What became of the findings on bc5ebbafe

| Finding at bc5ebbafe | State at 900f240ed |
|---|---|
| M1 (must): a row deleted for good (import schedule, website source, playbook section) came back with a version it had before. My run: versions 1, 2, 3, deleted, restored at version 2. | **Repaired** (0d667b6e8, `REMOVALS`, KR3-18). My run now: 4; after two more changes, a removal and a restore: 7. Plants Q9 and Q10 are caught. Rest: N3. |
| S1: the swap waited for the records lock without limit; every later save waited behind it and ended as an internal error. | **Repaired** for the wait (dd74233f3). Its tests (S1 above) and the code it retries on (S2): repaired in 900f240ed. Open: the 500 answer (S3). |
| S2: `versions` shown to an audit reader for whom the counts are cut. | **Repaired** (07d12ce81, `packages/server/src/procedures/audit.ts` line 78). Plant Q11 is caught. |
| S3: no test for the undo point, for "greatest restored", for the ids of a resumed swap. | **Repaired** for two (Q2 and Q1 are caught now). The undo point: N1. |
| S4: `records_v2` of a tenant on the old table was raised, so an old copy could look current at the next move. | **Repaired** (dd74233f3, `versions.ts` line 69, KR3-19). My run: tenant put back on the old table, saved, restored, moved again. The old copy stays at version 2, the record gets 4, the move copies it, the read is the same before and after. Plants Q7 and Q8 are caught. |
| S5: KR3-2 said more than holds. | **Repaired** in the text (N12). |
| N1 old: the case named for the undo did not pin the raise of the second swap. | **Repaired**: it now expects a version above the one held. By reading, not planted again. |
| N6 old: the new tests failed with `LOGS_TEST_FLAG=v2` and one file with three databases. | **Repaired** (0d667b6e8). Cause: test helpers read `tenant.audit_log` only; the three-database environment writes to `audit_log_v2`. No fault of the product. All three runs pass now. |
| Old notes on the tenant condition, guard tables, the snapshot, the undo window, the reserved lock, hooks, the red gate. | Stand: N2, N6 to N10, N13. |

## Answers to the five added questions (by a run)

- (a) The remembered number is in the audit entries `tenant.restore.applied` (`detail.versions`),
  in tables of the kind `keep`; a restore does not rewind them. My run: restore (5), restore to a
  later point (10), restore to a time before the first record (11, table empty), a new record
  deleted and another made, the first point again (12), the undo point (13). Saves with 3, 4, 5,
  8, 9, 10 and 11 are all refused. Only entries written after the restore point are ever needed,
  so old months of the log may be archived as long as they are older than the oldest point.
- (b) A record nobody changed jumps too (2 to 5). A save with 2 gets the ordinary `CONFLICT` with
  the current record; after a reload the save is accepted. Over the API: status 409
  (`after-restore.test.ts`).
- (c) The history has a gap and its readers do not mind. Paging by two: `[8,7] [6,2] [1]`. A save
  based on the given version is merged over complete rows. A later restore to a point after the
  jump, one before it and the undo all work.
- (d) Lock order: shared records lock (every write, the swap's too), the run's lock (tried), the
  exclusive records lock (500 ms at a time), the rows of `lockBeforeSwap`. No other code goes from
  shared to exclusive on this lock inside one transaction. A read does not wait (4 to 22 ms). A
  save against a swap that holds the lock: S3. A save while the swap only waits: under 500 ms.
- (e) S2 of the first round: it was shown, and is cut now.

## Planted faults

One at a time; the file was put back with `git checkout` each time.

First round, at bc5ebbafe:

| # | Fault | Caught by |
|---|---|---|
| P1 | no raise when an earlier swap of the tenant exists (the undo) | `record-version.test.ts`: "a record made after the point ..." and "a version given by an earlier restore ..." |
| P2 | a table left empty is not named in the entry | the same two cases |
| P3 | deleted records not counted in the greatest version | `record-version.test.ts`: "a record deleted since the point comes back above every version it had" |
| P4 | the remembered floor ignored | the same two cases as P1 |
| P5 | off-by-one, exactly the old greatest version | `record-version.test.ts`: five cases |
| P6 | the exclusive lock left out | `record-version.test.ts`: "a write under way ..."; `swap.test.ts`: TSCH2S07b, TSCH2S08b |
| P24 | the lock taken after the versions were read | `record-version.test.ts`: "a write under way ..." |
| P7 | events judged by `created_at` again (swap and preview) | `commit-order.test.ts`: "the preview counts ..." and "the restore sets its event aside ..." |
| P8 | invitations judged by `created_at` again | the same two cases |
| P9 | the preview alone by `created_at` | `commit-order.test.ts`: "the preview counts ..." |
| P9b | the swap alone by `created_at` | `commit-order.test.ts`: "the restore sets its event aside ..." |
| P11 | wrong side: events the snapshot holds are set aside too | the same two cases |
| P12 | the hook's `before` run after the rows are replaced | `commit-order.test.ts`: the three hook cases |
| P13 | the second worker waits for the run's lock | `swap.test.ts`: "the second stops while the first is about to take the records lock" |
| P14 | the delete of invitations not bound to the tenant | `packages/server/test/isolation/tenant-restore.test.ts`: "the auth phase for A deletes no member, invitation or session of B" |
| P16 | the plan's read of invitations not bound to the tenant | the same case |
| P18 | the old table `records` of a split tenant raised too | `swap.test.ts`: ten cases |
| P10 | the undo point from the begin time again | not caught |
| P21 | the greatest restored version ignored | not caught |
| P19 | the ids of a resumed swap by `created_at` again | not caught |
| P15 | the raise without the tenant condition | not caught, no effect (N6) |
| P17 | guard tables not filtered out | not caught, no effect today (N7) |

Third round, at 900f240ed:

| # | Fault | Caught by |
|---|---|---|
| R1 | every 55P03 tried again (the condition `held` taken out) | `swap.test.ts`: "a lock a hook is not granted ends the run at once; hooks wait without the short limit" |
| R2 | the lock counted as held before it is taken, so its timeout is not tried again | `swap.test.ts`: "one that saves again inside itself ... goes on, and the swap follows" and "one that does not end: the run stays `swapping` with `swap_busy` ..." |

Second round, at ed9a3937e:

| # | Fault | Caught by |
|---|---|---|
| Q11 | `versions` taken out of `COUNTS_OF_ALL` | `packages/server/test/procedures/audit.test.ts`: "the counts of all record types together, for who reads all of every type" |
| Q9 | the versions of removals ignored | `record-version.test.ts`: "a row the product deleted for good comes back above every version it had" |
| Q10 | `knowledge.source.remove` without the version | the same case |
| Q2 | P21 again: the greatest restored version ignored | the same case (the group with version 9) |
| Q1 | P19 again: the ids of a resumed swap by `created_at` | `commit-order.test.ts`: "the restore sets its event aside and deletes its invitation, as the preview said" |
| Q7 | both record tables raised again | `record-version.test.ts`: "of the two record tables only the one in use is raised ..." |
| Q8 | the remembered number counted for its own table only | the same case |
| Q3 | P10 again: the undo point from the begin time | **not caught** (N1) |
| Q4 | the lock timeout not set back to 0 after the lock | **not caught** at ed9a3937e (S1); a case of 900f240ed now checks it (by reading) |
| Q5 | no retry: a lock timeout ends the run | **not caught** at ed9a3937e (S1); R2 of the third round is the same kind and is caught |
| Q6 | the wait for the lock without limit | **not caught** at ed9a3937e (S1); the `swap_busy` case of 900f240ed needs the limit (by reading) |

## Lines removed in tests

Read all of them, in all five steps. No assertion was weakened. Changed in meaning at
bc5ebbafe: TSCH2S07b and TSCH2S08b expect `schedule_slot_taken` in place of `schedule_not_bound`
(KR3-6: the booking now waits before it reads). The totals case no longer runs "swap first, job
second": that order cannot happen any more for a writer of an app role; the new order and a late
writer are run. In step 4 `expectRaised` expects the unread record table not to be raised, which
follows KR3-19. Steps 2 to 5 only add assertions otherwise; step 5 removes one call (`backdateTenant`) from the
setup of `after-restore.test.ts` and no assertion.

## What I could not check

- Nothing was restored in a hosted database (Neon). The fake snapshot source was used throughout.
- The times of the rehearsal in the report (825 ms, 1.4 s) were not measured again.
- `pnpm verify` was not run by me.
- The outbox worker itself was not run against a swap. I ran its pattern: a write that saves
  again inside its own open transaction.
- The cause of N11 for certain (see there).
- At 900f240ed I ran only `swap.test.ts` and `after-restore.test.ts`, as asked. The other files
  and the variants were last run at ed9a3937e; the last commit changes `swap.ts` in `swapOnce` and
  two lines of `swapChange` only.
- Writers of tenant rows that do not go through `getTenantDb` were not searched for.
- The two changed `.d.ts` files were read, not type-checked by me.

## What I ran

Local PostgreSQL 16. "Final" means the tree at ed9a3937e, the head of step 4. One capture-heavy command at a time.

At bc5ebbafe:

- `npx vitest run` of `record-version` (8 passed), `commit-order` (7), `swap` (22) and every other
  file of `packages/server-admin/test/restore`: all passed. A first try with two commands of
  several files at once failed in three files with "out of shared memory" while capturing; each
  passed alone.
- `packages/server-admin/test/logs/restore-both.test.ts` (also with `LOGS_TEST_FLAG=v2`),
  `packages/server-admin/test/totals-lifecycle.test.ts`,
  `packages/server/test/isolation/tenant-restore.test.ts` (10): passed.
- `RECORDS_TEST_LAYOUT=legacy`: `record-version`, `swap`: passed.
- `LOGS_TEST_FLAG=v2`: `commit-order` 4 of 7 failed. `ERP_TEST_ENV=split`: `other-tenants` 2 of 3
  failed, twice. Both in the test helpers (see the table above).
- My own test file (kept outside the tree, copied in for a run and removed): the cases of M1, (a),
  (b), (c), (d). Default layout, legacy layout, v2 log tables. The case of M1 failed each time.
- `packages/server/test/procedures/audit.test.ts` with `versions` added to one seeded detail, then
  put back: the reader got the versions.
- The 22 plants of the first round.
- Catalog reads with `psql`: columns named `version`, the row policy, the roles, foreign keys
  with cascade onto the raised tables (none).

At 07d12ce81:

- `after-restore.test.ts`: passed alone, passed and failed once each beside `audit.test.ts` (N11).
- `packages/server/test/procedures/audit.test.ts`: 27 passed.

Final:

- `record-version` 11 passed, `commit-order` 7, `swap` 22, `after-restore` 2.
- `ERP_TEST_ENV=split`: `other-tenants` 3 passed, `record-version` 11 passed.
- `LOGS_TEST_FLAG=v2`: `commit-order` 7 passed, `record-version` 11 passed.
- `RECORDS_TEST_LAYOUT=legacy`: `record-version` 11 passed, `swap` 22 passed. A default run
  afterwards put the test database's layout flag back.
- `other-tenants` with `imports` (5), `import-schedules` with `source` (10), the nine other files
  of the restore folder (94), `restore-both` (5), `totals-lifecycle` (13), the isolation file (10),
  `packages/server/test/knowledge/sources.test.ts` with `audit.test.ts` (39): all passed.
- My own file, six cases, all passed: M1 again (4, then 7), (a), (b), (c), the swap held open, a
  writer under way with a third and a fourth save, a writer that saves inside its transaction,
  a hook that throws 55P03 (S2).
- My own second file: a tenant put back on the old record table with `revertTenantRecords`,
  restored, then moved again with `splitRecords` for this tenant only: passed (S4 of the first
  round).
- The 11 plants of the second round.

At 900f240ed:

- `swap.test.ts`: 25 passed. `after-restore.test.ts`: 2 passed. One run each.
- The two plants of the third round, each with `swap.test.ts`.

## What I read

- `CLAUDE.md`; `docs/DECISIONS.md` KR3-1 to KR3-19; `autobuild/reports/keeper-repairs-3.md` in all
  its states; the new lines of `autobuild/FINDINGS.md`; the changes of `docs/HOWTO.md` and
  `docs/RUNBOOK.md`.
- The five diffs whole, with every removed line of the tests; `tools/db/prune-test-tenants.mjs`.
- `packages/server-admin/src/restore/swap.ts` whole; `versions.ts`, `point.ts`, `replay.ts`,
  `access.ts`, `errors.ts` (codes), the head of `source.ts`, the run loop and the failure rule of
  `engine.ts`, the outbox step of `count.ts`; `packages/server-admin/src/auth/tenant-restore.ts`.
- The tests `record-version`, `commit-order`, `after-restore`, `swap-support`, the changed parts
  of `swap`, `other-tenants`, `imports`, `import-schedules`, `restore-both`, `totals-lifecycle`,
  the isolation file, `audit.test.ts`; `tools/db/global-setup.mjs` (pruning of test tenants).
- `packages/db/src/tenant-db.ts` (the prologue of a transaction, the limits),
  `records-split.ts` (locks, copy rule, check, revert, the engine's options), `outbox.ts`,
  `write-path.ts`, `restore.ts`, `tenant-tables.ts` (the kinds),
  `packages/db/migrations/tenant/3810_restore_stage.sql`.
- `packages/records/src/store/merge.ts`, `history.ts`, the version parts of `write.ts`.
- `packages/server/src/procedures/audit.ts`, `middleware/procedure-errors.ts`, `store-errors.ts`,
  `middleware/hosting.ts`, `import-schedules/store.ts`, `knowledge/sources.ts`,
  `knowledge/playbooks.ts`, `schedule/settings.ts`, `workflows/plans.ts`,
  `jobs/workflows-trigger.ts`.
- By search: every taker of an advisory lock in `packages/*/src`; every `delete from` of a raised
  table in `packages`, `tools`, `templates`, `apps` and the tenant migrations; every use of the
  code 55P03, `nowait` and `lock_timeout`.

## Closing: 900f240ed..d4e1ee35b (read only)

Verdict: **approved at d4e1ee35b.** This step was reviewed by reading. I ran nothing, because the
final checks were running on the checkout.

- The only product change is in `packages/server-admin/src/restore/swap.ts`: the parameter `db` of
  `swapOnce` is typed `TenantDb` instead of `ReturnType<typeof getTenantDb>`, with a type import.
  `getTenantDb` is declared to return `TenantDb`, so the type is the same. Nothing changes at run
  time.
- It satisfies the source guard `packages/server-admin/test/tenant-access/logged.test.ts` and does
  not slip past it. The guard protects that no file of `src/` opens a tenant database outside the
  named entries. A parameter type opens nothing. The opener is still called once in the file, at
  line 628 (`const db = getTenantDb(run.tenantId, 'admin');`), which is the entry "swappingPhase".
  `swapOnce` is not exported and gets its database only from there.
- The guard was red from dd74233f3 on, where that line came in. So it was red at ed9a3937e and at
  900f240ed, which this review approved. I had not run that file, nor `pnpm verify`. The approval
  of those heads did not cover it.
- That the guard is green at d4e1ee35b is from reading its rule, not from a run.
- The new line in `autobuild/FINDINGS.md` about two test processes agrees with N11. I cannot
  confirm its detail that a third process closed 10 tenants in the failing run; in my outputs that
  count belongs to a later run that passed.

## Closing 2: d4e1ee35b..8b5bfea86 (deadlocks)

Verdict: **approved at 8b5bfea86.** No finding marked must or should. Four notes.

The change: `swapOnce` (`packages/server-admin/src/restore/swap.ts` line 598) also tries the swap
again when PostgreSQL ended it to break a deadlock (40P01), whether or not it held the records lock.

What I judged, and how:

- "Every write of an app role takes the records lock before a row": true, by reading
  `packages/db/src/tenant-db.ts`. A transaction on a tenant is `read only` or goes through
  `runWriteTransaction`, whose only callers are `commitChange` and the outbox functions of
  `write-path.ts`. For every role but the migrator (`client`, `admin`, `dispatch`) its second
  statement takes the hosting lock and the shared records lock, before `fn` runs. I searched for
  other ways: statements sent outside a transaction (`tenantStatement`) are the purge of a tenant
  (refused while a restore run is open, and a restore is refused while a deletion is open), the
  change feed's `feed.expire()` (it empties parts of schema `feed_part`, no tenant row) and reads.
  No SQL function of the tenant migrations writes tenant rows for an app role outside these.
- So a save of two records cannot meet the swap in a deadlock, in either order: the swap waits for
  the lock with no row touched. The two new cases show it (the swap's backend holds no row lock on
  a tenant table while it waits). With the exclusive lock taken out (plant X2) both go red on that
  assertion.
- Can the retry run a swap twice? No. A deadlock ends the transaction before it commits, so
  everything is rolled back, also when it is found at commit. Each try begins with the check for
  the run's `tenant.restore.applied` entry. The new case ends with exactly one entry.
- Can it repeat an effect of a hook? Inside the transaction no (rolled back). A hook is called
  again in the next try (the new case counts two calls of `before`), so an effect outside the
  transaction would be repeated (note 2).
- Can it hide an error or loop? One call tries 20 times at most, then `swap_busy`, and the run is
  resumed. See note 1.
- Do the tests go red without what they guard? Yes: plants X1 and X2 below.

Notes:

- 1: every error with the code 40P01 is tried again, wherever it came from. The run row keeps no
  trace of it: after 20 tries it reads `swapping` with "busy". A tool that keeps colliding keeps
  the run there. Each try that ends in a deadlock holds the tenant's saves from the lock until
  PostgreSQL finds the deadlock (one second at least). This is bounded per call and nothing is
  lost; a log line with the true code would help whoever looks at a stuck run. By reading.
- 2: `packages/server-admin/src/restore/replay.ts` does not say that a hook may be called more
  than once for one run and must keep its effects inside `tx`. That was already so after
  `needs_command`; it is more likely now.
- 3: the case with the migrator needs PostgreSQL to end the swap, not the tool. That holds while
  the tool's second statement comes within the deadlock timeout (1 s) after the swap began to
  wait. Under heavy load the tool could be ended instead and the case would fail. Not seen.
- 4: the list of KR3-20 names examples, not all: the upkeep of the log parts (`pnpm db:parts`),
  the tools that write the storage state and any online step also work as the migrator. The text
  in `docs/ARCHITECTURE.md` says it in general, and the repair does not depend on the list.

Planted faults (one at a time, `swap.ts` put back with `git checkout` each time):

| # | Fault | Caught by |
|---|---|---|
| X1 | a deadlock is not tried again | `swap.test.ts`: "a tool of the migrator, which takes no records lock: a deadlock ends one try of the swap, not the run" |
| X2 | the swap takes no exclusive records lock | `swap.test.ts`: "a save, in the order of their ids ..." and "a save, in the opposite order ..." (run alone with `-t`, on the assertion that nothing was written); in the whole file eight cases fail |

What I could not check: that every tool ended by a deadlock is run again (KR3-20 says so; I read
only that `records-split.ts` and `logs-switch.ts` try again). A deadlock found at commit was not
produced. Note 1 was not run.

What I ran: `npx vitest run packages/server-admin/test/restore/swap.test.ts`, 28 passed; the same
file with X1 (1 failed) and X2 (8 failed); the three new cases alone with X2 (2 failed, 1 passed).
One process at a time. Nothing else.

What I read: the diff `d4e1ee35b..8b5bfea86` whole; `packages/db/src/tenant-db.ts` (the start of a
transaction, `runWriteTransaction`, `tenantStatement` and its callers), `write-path.ts` (the outbox
transactions), `change-feed.ts`, `purge.ts`, the function `feed.expire()`, the head of
`restore/replay.ts`, `lifecycle/delete.ts` (the open-run check), `waiterOf` of `swap-support.ts`;
by search: every file that works as the migrator, and every write of a tenant table next to a
connection of its own.
