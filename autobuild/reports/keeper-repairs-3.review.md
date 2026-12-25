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

## Closing 3: b5e778565..d6bc1a7d8 (KR3-21 to KR3-23) and the merge cbee652db

Reviewed at the local head 5a7ad163c. I did not see the work. I repaired nothing.

### Part 1: the settings rows, the old sources, the held-up save

Verdict: **not approved, one must.** The change does what its two goals say, as far as I could
break it. But the ruling it rests on (KR3-21: "a new record has a new id") is not true, and a run
shows the fault of the need itself for such a record.

**Must**

- M1, `packages/records/src/store/write.ts:235-236` and `:264-265`,
  `packages/api-contract/src/schemas/records.ts:232`, `packages/server/src/procedures/records.ts:34-35`,
  `packages/server-admin/src/restore/versions.ts:234-251`. A record made with an id its caller
  gave can come back at version 1 under the same id. `records.create` takes an `id` (public API
  too; the offline app always sends one). The swap raises only rows that exist after it. A record
  made after the restore point is gone after the restore, the id is free again (`id_taken` no
  longer answers), and a new create under that id begins at 1.
  My run (own test, not in the tree): made with a given id, v1; changed, v2; the client reads v2;
  restore to the point (the entry says `records_v2: 3`), the record is gone; made again under the
  same id, v1; changed by somebody else, v2; the client's save with v2 is **accepted** and
  overwrites content it never saw. It needs a caller that makes the record again under its own
  id. An integration that syncs by its own ids does that after a restore by design.
  Read, not run: `tenant.import_schedules` is the same (the client makes the id,
  `packages/api-contract/src/contract/import-schedules.ts:207`,
  `packages/server/src/import-schedules/store.ts:244-250`); there a removal and a new add under
  the same id begin at 1 even without a restore.
  The guard "every restored table with a version and a fixed key ..." of `record-version.test.ts`
  sorts tables by "no `id` in the key", so it cannot see this.

**Should**

- S1, goal 2 is met only where `procedureErrors` runs
  (`packages/server/src/middleware/procedure-errors.ts:46`: the client API, the portal API, the
  API by key). Nothing else reads the mark. A held-up save still answers 500 through
  `packages/server/src/app.ts:241-249`, `routes/scim.ts:151`, `routes/sso.ts:136`,
  `routes/oauth-callback.ts:91`, `portal/app.ts`, and through the staff API
  (`packages/server-admin/src/app.ts:307` and `:491`). Jobs do not use the mark; they are tried
  again as before. The audit export only reads and is never held up. Read, not run.
- S2, "wrote nothing" is true of the held-up change, not of the request. The mark is set per
  transaction (`packages/db/src/tenant-db.ts:1053-1058`, `:1103-1107`). A procedure with several
  changes gets `TENANT_BUSY` when a later one is held up, though the earlier ones are saved.
  Example: `queueOutbound` (`packages/server/src/inbox/outbound.ts:285`, the record create after
  it, `:402`), called by `packages/server/src/procedures/inbox.ts:456`. After a restore's swap the
  earlier rows of restored tables are gone anyway; rows of kept tables and work outside the
  database stay. The web client does not repeat a save by itself (`apps/client/src/api.ts:208`);
  a caller of the API that repeats on 429 would. KR3-23 and the comment at
  `procedure-errors.ts:30-32` should say "this change", or the answer should be given only when
  no earlier change of the request was saved. Read, not run.

**Note**

- 1: the empty rows, every reader. `schedule_settings`: `schedule/settings.ts:55-61` and `:98-115`
  (defaults; version counts on), `holds.ts:136-144` (empty bindings: not bound, as no row),
  `book.ts:539-544` (finds a row now and goes on to `writeHold`, which refuses the same way),
  `sweep.ts:185`, `calendly.ts:337`, `calendars/link.ts:253` (lock only), `binding/by-keys.ts:173-177`
  and `:242-248` (`{}` reads as not bound). `inbox_settings`: `inbox/ai/settings.ts:414-419` and
  `inbox/handoff/locks.ts:100-104` (`{}` parses to the defaults; I ran the parse, it equals the
  defaults), `inbox/leads-resolve.ts:223-229` (no lead type: not bound), `procedures/inbox.ts:187-193`
  and `:231-246` (version counts on). `module_settings`: `settings-module/store.ts:44-60`,
  `packages/settings-registry/src/resolve.ts:134`, `:159`, `:222`, `settings-module/resolver.ts:82`
  (a tombstone is skipped as no row; the preset or default below applies). Every insert of the
  three tables is an upsert or does nothing on a row. No job, seed, template or tool names the
  tables. No reader treats the empty row differently, but for the version, which is wanted.
- 2: `HARMLESS_KEYS` holds for the real writers. `applyPack` (`packages/server/src/packs/apply.ts:155-240`)
  takes a version but sends no content. `setOverride` sends no version.
- 3: the count of entries bounds a source's version. Every writer that raises
  `knowledge_sources.version` is one `commitChange` on the source, one step each
  (`knowledge/crawl-job.ts:94-116`, `knowledge/sources.ts:246-250`). Each crawled page writes one
  more entry on the source (`crawl-job.ts:169-171`), so the count can be far above the last
  version: all sources then jump by the number of pages once. No migration or SQL function writes
  the column. The count holds because a removal without a number is older than any raise.
- 4: the count query (`versions.ts:205-218`) reads the tenant's log once more under the swap's
  lock. The log has only its primary key as an index. The query beside it does the same.
- 5: the mark. `waiting` belongs to one try and is true only during the statement that enters and
  takes the lock, so an error after work of the change ran is not marked (plants K1, K3). An inner
  save that is held up marks its own error; the outer change is rolled back by it.
- 6: the settings case does not send a stale save of the inbox's AI settings; it reads the row.
  The other two tables are proved through their real saves.
- 7: the test changes weaken nothing. `after-restore.test.ts` now expects 429 `TENANT_BUSY` in
  place of 500. `other-tenants.test.ts` and `swap.test.ts` take the empty settings out of the
  comparison with `takeEmptySettings`, which fails for a row that holds anything.

Planted faults (one at a time, each file put back with `git checkout`):

| # | Fault | Caught by |
|---|---|---|
| K1 | the mark is set whether the write waited or not | `storage-state.test.ts`: "a write that got the lock and ran out of time in its own work is not marked as held up" |
| K2 | `waiting` is never set | `storage-state.test.ts`: the two cases of a write that waits for the lock |
| K3 | `waiting` is not cleared after the lock | `storage-state.test.ts`: the same case as K1 |
| K4 | the API does not map the mark | `after-restore.test.ts`: "a save sent while the swap runs waits for it ..." |
| K5 | no empty form is left | `record-version.test.ts`: the settings case (and the source case after it, which needs the same two restores) |
| K6 | entries without a number are not counted | `record-version.test.ts`: the source case |
| K7 | `inbox_settings` taken out of `EMPTY_FORMS` | `record-version.test.ts`: the settings case and the guard of the two lists |

### Part 2: the merge cbee652db

Verdict: **approved.** One should on a test, one on the bookkeeping.

- Lines. The merge equals main in every file the branch did not change. It equals the branch in
  every file main did not change, but for `record-version.test.ts` (the two new cases). Both sides
  changed five documents: every line either side added is there, and no removed line came back.
  One line of main was rewritten by hand: the finding of need A12-54-3 in `autobuild/FINDINGS.md`
  lost "OPEN" and got "closed by the keeper repairs 3 entry of the same need".
- New tables with a whole-number version: none. Main adds no tenant migration. Its platform
  tables (`finder_catalogues`, `finder_changes`, `finder_identity`, `finder_removals`, `ads_pace`,
  `ads_pace_tenants`, `ads_holds`, `ads_alarms`, `ads_managers`) have no such column; two
  migrations raise `staff.roles.version`, which no restore touches.
- New writers of tenant rows: one, `setRecordOwner` (`packages/records/src/store/owner.ts:61`). It
  goes through `withCommand` and `commitChange`, so it takes the records lock before its first row.
  My search of main's changes found no other: no new pool or statement of its own on a tenant
  table; the advertising, finder and intake code writes platform tables or calls stores that were
  there. `platform.ads_pace_tenants` and `platform.ads_alarms` are named `keep` in `outside.ts`.

**Should**

- S3, `packages/server-admin/test/restore/record-version.test.ts:399-418`. The first new case is
  half a proof. It fails when the hand-over does not compare the version (plant M3). It passes
  when the swap does not raise the records at all (plant M2): the case before it has then already
  moved the record on with its own stale save. Give the hand-over a restored record of its own,
  as the first stale write after the restore.
- S4, `autobuild/wip/restore-version.test.patch` and `restore-version.test.output.txt` are still
  in the tree. Main's finding says whoever repairs the swap deletes both. The merge marked that
  finding closed; with M1 open, that is early.

**Note**

- 8: the second new case (`:550-586`) is a real proof: without the shared lock the hand-over does
  not wait and the case fails (plant M1). It also shows that no row lock is held while it waits.

| # | Fault | Caught by |
|---|---|---|
| M1 | a write takes no shared records lock | "the hand-over of a record waits for the lock of a swap before it holds a row" |
| M2 | the swap does not raise the record tables | seven cases; **not** the first hand-over case |
| M3 | the hand-over does not compare the version | "the hand-over of a record to another owner refuses the version from before the restore too" |

### What I could not check

- `pnpm verify` and the browser suites: not run. The legacy record layout and the split
  environment: not run in this round.
- What the preview and its counts show for the empty rows after a restore: not looked at.
- S1 and S2: read, not produced by a run. The import schedule side of M1: read, not run.
- A stale save of the inbox's AI settings after a restore: not run.

### What I ran

One vitest process at a time. At the head, all passed: `record-version.test.ts` (16), the same
with `LOGS_TEST_FLAG=v2` (16), `swap.test.ts` (28), `other-tenants.test.ts` (3),
`after-restore.test.ts` (2), `commit-order.test.ts` (7), `packages/db/test/storage-state.test.ts`
(29), `packages/records/test/owner` with `tenant-access/logged.test.ts` and `restore/outside.test.ts`
(9 files, 346). Ten plants, each with the file named in its table. My own scenario for M1 as a
test file copied into `packages/server-admin/test/restore/` for one run and removed again
(1 failed, as M1 says). A parse of empty AI settings against the defaults.

### What I read

The diff `b5e778565..d6bc1a7d8` whole, code and tests; KR3-21 to KR3-23. Every file that names
`module_settings`, `schedule_settings` or `inbox_settings` (migrations 3600, 3620, 3720, 3721,
3790, 3791 and the readers in note 1). `packs/apply.ts`, `knowledge/sources.ts`,
`knowledge/crawl-job.ts`, `records/src/store/write.ts` (create), `records/src/store/owner.ts`,
`import-schedules/store.ts` (add), `inbox/outbound.ts`, the catch of `transactionOn`, every reader
of the mark and every place that maps `TenantBusyError`. For the merge: the three-way comparison
of file lists and of the five documents by a script of my own, main's migrations, and a search of
every file main added or changed for writers of tenant rows.

## Closing 4: 5a7ad163c..3873a944a (the answers to Closing 3)

Read: the whole diff, both commits. Run, one vitest process at a time: `record-version.test.ts` at
the head (16 passed); the same with plant M2 again; the same with
`autobuild/wip/restore-chosen-id.test.patch` applied, then the file put back.

### Part 1

Verdict: **approved as a batch that leaves M1 open and says so.** M1 is not repaired. It is named
in KR3-24, in `autobuild/FINDINGS.md` (OPEN, for the keeper) and in the report, and kept as a red
test. No new must.

- The red test is real. Applied to the head it gives what its output file says: 1 failed, 16
  passed; the stale save "resolved instead of rejecting". It applies cleanly. It expects a repair
  by versions; a repair that refuses the id (below) would need another last step.
- Nothing is worse than main because M1 stays. On main the record made again begins at 1 too, and
  there every other record also meets its old versions. Here only a row made again under a chosen
  id does. The raise, the empty rows and the next swap do not depend on that row's number.
- KR3-21: the false sentence is corrected. KR3-23, `procedure-errors.ts:30-33`, the finding and
  the report now say "that change" and name the ways that still answer 500 (S1, S2: wording only,
  as asked).

**Should** (wording of KR3-24; the keeper decides on it)

- S5, a way without a migration exists; KR3-24 reads as if none did. The swap can leave each
  record it would take away as a deleted, emptied row at the table's new version, as KR3-21 does
  for settings. The contract already refuses that id: records.md §6.8, "an id already used ... by
  a deleted row too, `id_taken`" (`packages/records/src/store/write.ts:264-265` reads without
  `deleted_at`). No kept table, no lookup, no change of "version 1". Its price: one row stays per
  record made after the point, of a type the restored configuration may not have; counts and
  quotas see it; it does not help the schedules. I did not try it. The kept table is the cleaner
  way; the ruling should name this one as not chosen, with the price.
  The other ways I looked for do not hold: the audit log has no index by object or action (a scan
  at each create with an id; the offline app always sends one); `change_log` is cut by age and has
  no index by record; `command_log` is swept; `storage_state` is closed to the app roles (checked
  in the catalog).
- S6, "answered from `command_log`, which is kept" is true for 14 days only. The restore keeps the
  table, but the sweep deletes commands older than `COMMAND_LOG_DAYS`
  (`packages/db/src/command-log.ts:21`, `:161-170`; run by `packages/server/src/jobs/record-jobs.ts:41`).
  After that a repeat of the same command is a new create under the same id.

**Note**

- 9: "a create is version 1" stands in records.md §6.8 ("The row gets `version` 1") and in the
  table of §6.12; KR3-24 names only §6.12.
- 10: the other claims of KR3-24 are right: both creates take the caller's id; `record_versions`
  is restored; a deleted schedule made again under its id begins at 1 (read).
- 11: KR3-23 names the staff app, SCIM, SSO and the OAuth callback. The plain routes of the client
  app and of the portal app (`onError` of `packages/server/src/app.ts:241`, `portal/app.ts`) are the
  same.

### Part 2

Verdict: **approved.** S3 and S4 are done.

- S3: the stale hand-over is now the first stale write on A after its restore
  (`record-version.test.ts:413-414`). With plant M2 (no raise of the record tables) the case now
  fails there: "expected 4 to be 'conflict'". The control and the lock case use the same helper.
- S4: the old patch and its output are deleted. It held three cases (the control, after a
  restore, after the undo) and the check for leftovers. All four are in the suite; the undo case
  there asks more.

| # | Fault | Caught by |
|---|---|---|
| M2 again | the swap does not raise the record tables | seven cases, the first at the hand-over (`:414`) |

Not checked: `pnpm verify`; the way of S5 by a run; the schedule side of M1 by a run.

## Closing 5: 3873a944a..bb2fdc50a (order 452, KR3-24 again, the merge of main 72a6fb265)

Read only. No test, no plant, nothing run but `git` and searches.

Verdict: **approved.** No new must. M1 stays open as KR3-24 names it.

### Order 452 (KR3-25)

- No name and no e-mail address, true by reading. The plan reads ids, roles and times only
  (`packages/server-admin/src/auth/tenant-restore.ts:106-112`, `:143-147`, `:196-214`). The report
  holds counts and ids (`restore/count.ts:521-525`, `restore/access.ts:78-91`). The staff API
  answers the run row with that report (`procedures/tenant-restore.ts:158-184`; `requestedBy` is a
  staff id). The audit rows hold totals (`restore/engine.ts:297-302`, `:474`). The tool prints the
  state and totals (`tools/tenant-restore/cli.ts:233-241`, `:354-390`); it takes the staff member's
  e-mail as an argument and writes it nowhere. The only free text is the reason the staff member
  typed; it stays in the run row and the staff log.
- An erased person and a person whose account is gone are one list, so the report does not single
  out the erased one. Their id was in `membersNotRestored` before; nothing new is shown but the
  mark.
- `membersGone` is right in these cases: a dry run and a real run without `restoreRemovedAccess`
  (those without an account or excluded; the rest are whom the option gives back); a real run with
  it (the same as `membersNotRestored`, because only such people are left out,
  `tenant-restore.ts:187-193`); a repeated auth phase (the saved plan gives the same list, and the
  lists are joined, `access.ts:172-189`).

**Should**

- S7, `packages/server-admin/src/restore/access.ts:160`. A plan saved in the cursor by the code
  before this change has no `gone`. It is read as an empty list, and the report then says
  `membersGone: []` beside a `membersNotRestored` that may hold gone people. That reads as "nobody
  is gone for good". It takes a real run stopped in its auth phase across the deploy. Better: no
  `membersGone` in the report when the saved plan has none (with `restoreRemovedAccess` it equals
  `membersNotRestored`). KR3-25 should also say that a report without the list, made before this
  change, means "not known", not "nobody".

**Note**

- 12: the list is as old as the preview. A person erased between the preview and the start is
  missing in the preview; the real run plans again and reports truly.
- 13: no product code registers a provider of excluded users yet (searched; only the test does).
  Until one does, the list holds only people without an account. When one does and the erased
  person's account row still exists, a screen that turns ids into names must not look that id up.
- 14: the new check in `auth.test.ts:403` looks for "@" only. That there is no name is true by
  reading, not by a test.

### KR3-24 and KR3-23, the new wording

Right now. KR3-24 says the 14 days of `command_log`, names §6.8 and §6.12, and names the way
without a migration as not chosen, with its price; it adds that the caller could then never make
its record again under its id, which is true. KR3-23 names the plain routes too.

### The merge bb2fdc50a (main 72a6fb265)

- Nothing lost. The merge equals main in every file the branch did not change. In
  `docs/DECISIONS.md`, the one file both changed, every added line of both sides is there.
- No new writer of tenant rows and no migration: main brings three files of
  `packages/server/src/intake` without a statement or a database call, tests and two documents.
- Note 15: the merge commit holds two lines of its own, `gone` in the expected plan of
  `packages/server-admin/test/restore/auth.test.ts:479` and of
  `packages/server/test/isolation/tenant-restore.test.ts:593`. Both are right and weaken nothing.
  They belong to the commit of order 452: without them the second file does not pass the type
  check at 7cb0d1023 (read, not run).

Not checked: any run. The full runs of others were under way.

S7 is repaired in 1de58de87 (read only, not run): a plan saved without `gone` keeps it unknown (`restore/access.ts:163`), `accessLists` and the auth phase then leave `membersGone` out of the report instead of writing an empty list (`:86`, `:188-190`), and KR3-25 says a report without the list means "not known". The new case in `auth.test.ts:501-517` expects the list absent beside a filled `membersNotRestored`; before the repair it was empty. Verdict unchanged: approved, no new must; M1 stays open as KR3-24 names it.

## Closing 6: two test files, not yet committed (read only)

Verdict: **approved.** No must.

- `packages/db/test/write-path/exports.test.ts`. `isWriteHeldUp` is harmless as an export: it looks one value up in a set and answers yes or no; it reaches no database and hands out nothing (`packages/db/src/connection-failure.ts:96-98`). `markHeldUp` is rightly not exported: `index.ts:28` names only the check, and the package's export map has no path to the file, so only `tenant-db.ts` sets the mark. A wrong mark would turn a 500 into a 429 and keep it from the error report, so it belongs to the write path alone. The edit does not weaken the guard: both lists are still compared whole, the new name stands in each with its reason, and two lines check that it takes one value and answers no for an error it was not given. The file is not under `test/contract`, so it is not a frozen test.
- `packages/server-admin/test/restore/commit-order.test.ts`. Lifting `TENANT_TX_LIMIT_MS` weakens nothing the file proves: no case of it is about the limit, and the file asserts order, not time. The limit is read when a transaction begins (`tenant-db.ts:113-118`, `:901`), so it covers exactly the changes held open across the capture. It is put back before the last writes of the hook and before any case, so every case and every restore runs under the usual limit.
- Note 16: a hook that fails or times out between the two lines leaves the value set. That matters little: no case runs then, `afterAll` only cleans up, and the file runs in the isolated project with a worker of its own, so no other file sees it. `vi.unstubAllEnvs()` in `afterAll` as well would close even that, and is the form `vitest.config.ts` asks of a file that shares its worker.
- Note 17: `vi.unstubAllEnvs()` puts back every stubbed value; this file stubs no other.
- Note 18: the export guard has been red since d6bc1a7d8, where `isWriteHeldUp` was exported. My approval of that diff in Closing 3 did not cover it: I never ran `exports.test.ts`. `commit-order.test.ts` passed when I ran it alone (7 passed); I did not see it under load.

Not checked: any run of either file, the full run with these edits, the type check and lint; that the isolated project gives each file a process of its own, which I took from the configuration (`isolate: true`, no pool named) and did not prove.

## Closing 7

Scope: the merge 74ce1746f of main 3ba862cac into the branch (base 72a6fb265, branch side 387cc3290), and fbaf3fc4e. Read only: git and grep. No test was run and no database was used.

Verdict: approved. No must.

1. Nothing was lost. The merge differs from the branch side only in the 133 files main changed, and from main only in the 43 files the branch changed. Four files were changed by both: `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` and `packages/db/src/tenant-db.ts`. In each, every line either side added is there, no line either side removed came back, and the merge adds no line of its own. In `tenant-db.ts` the merge is exactly main's change (the shared JSON types) plus the branch's change (the held-up mark). fbaf3fc4e changes the report only (one file, 28 lines).

2. Main brings no SQL file, no tenant table and no migration. `migrate.ts` and `online.ts` change only how JSON is encoded. No new code writes tenant rows: the changed staff procedures (e-mail pause, overrides, presets, trials, retention, deletion) only replace their own check of the tenant's row by `lockTenant`. The one new version check is `expectedVersion` of the configuration `rollback`. The swap publishes the restored configuration above both the greatest live version and the greatest restored one (`republishConfig`, swap.ts:311), so a number from before the restore is refused. The restore's version rule covers it.

3. Lock order. The restore engine writes only its own run rows in the platform schema, and `tenant-lock.ts` names the insert of a run as a known exception. The swap takes no platform row. `applyTenantAccess` takes its own advisory lock and then the tenant's members, invitations and sessions; it does not call `lockTenant`. Of the transactions that do call `lockTenant`, only the deletion (`lifecycle/delete.ts`) touches sign-in rows. So only a deletion can meet it, and a deletion is refused while a restore run is open. No must.

4. The section "The merge of main 3ba862cac" is true, with notes 19 and 20. The section "Not repaired" is true as far as code can show: the staff API does not map the held-up mark (only `procedure-errors.ts` of the client API does), the limit is 5 s unless a worker sets 30 s, the quoted text is the catalog's `rollback.failed`, an upgrade puts a failing tenant in its `failed` list, and KR3-24 is described as it stands.

Notes:

- Note 19. The report says the restore "takes members, then the organization, as the deletion does". That is true for those two. For invitations the order is the other way round: the deletion takes invitations, members, sessions, organization (`auth/tenant-data.ts:89-98`); the restore takes members, invitations, sessions. A ring is therefore possible in theory. It is shut out only by the rule that a tenant with an open restore is not deleted, and that rule is a check before the deletion, not a lock (the insert of a run locks nothing, as `tenant-lock.ts` says itself). The worst case is a deadlock error on one side; the deletion is run again and the apply is repeatable, so no row is harmed. Suggestion: say this in the report in one sentence, and let the keeper add `applyTenantAccess` to the list of transactions without the lock in `tenant-lock.ts`.
- Note 20. The report calls `expectedVersion` "a version a caller holds across a restore". In the code only `rollbackUpgrade` (`config/upgrade.ts:323`) passes it, and it reads the number in the same call just before. No API contract takes it from a client (`packages/api-contract` and `packages/api-contract-admin` are unchanged by main). The report's conclusion holds; the risk is smaller than the sentence says.
- Note 21. The report does not name one thing main changes for every connection: the JSON encoding (`JSON_TYPES`), now also on the platform pool the run rows go through. I read the restore's statements for it. They pass JSON as text through `::text::jsonb` (engine.ts:454, 710, 1068; versions.ts:162), or run on the tenant pool, which had these types before (swap.ts:170). So the restore stores the same as before. Read, not run.

Not checked: any run (no test, no `pnpm verify`, no `pnpm check`, so also not main's new `json-types` check on the merged tree, and not whether the tests of both sides pass together); the database; the figure "about 1.5 s for 20,000 records"; the sentence "the staff access log may name the attempt"; main's test files; main's client changes (two users in one browser, the offline app) beyond seeing that they bring no new version and choose no ids.

## Closing 8

Scope: commit b39882df4 (finding C-4 of chain F, KR3-26). Read only. No test was run, no plant was made, no database was used.

Verdict: the code closes C-4. A role that the restore gives back otherwise than it is live is listed, the start asks for the confirmation, and the real run counts again. One must, which is a text. Three shoulds.

What I checked and found right:

- The compared value is the role as a policy takes it: grants, rules, field rules, and the tag rules worked out with the fields of the same side (`rolesOf` with audience `any`, so member and portal roles). A tag put on a field since, or a tag a computed field takes from what it reads, changes the value and lists the role.
- Layers and pins: each side is built from its own pins and its own document, as the running app builds it (`loadPublished`). The swap publishes the restored version's document and pins, so the compared snapshot side is what is live after the swap.
- Both storage forms: a version is read in the form it was written in, on the side it is read from (`readVersionDoc`). Nothing in this path keeps a configuration under the tenant's id; the one cache holds template versions by template and version, which never change.
- A side that cannot be read: a missing table or column, or a document the code refuses, lists every role of the other side. A connection error is thrown, not read as "no roles". The snapshot keeps the error object, so the code and the class are still there.
- A dry run made before the list existed names no role. The real run finds the roles itself and refuses `access_review_required`, with the confirmation too. A new dry run is needed. A role changed between dry run and start is refused the same way.
- Ids: a role id is a lower-case UUID by the format, both lists are lower-cased, and users and roles carry their own prefix, so one cannot stand for the other.
- The list holds a role id and two counts, nothing else. It is read with the tenant set and with the tenant's id in the count query; template layers are shared content. The audit totals and the command's output hold no role id.
- KR3-26, design 2.7 and 3.3 and the threat model row say what the code does.

Must:

- M8-1 (text). `docs/RUNBOOK.md` was not changed. Step 4 does not name `access.roleDefinitionsChanged`. Step 5 still says the confirmation is needed "when the preview's `access.tenantRolesChanged` is not empty". A staff member who follows it sees an empty list, starts, gets `access_review_required` and finds no word on what to look at. The repair asks a person to review; the text that person reads must say so: name the list, say that each role comes back as it was at the point, and that the counts are the keys and portal users that keep the role.

Shoulds:

- S8. The totals (`reportTotals`, engine.ts:215) count users only. The command prints the totals and nothing else, so a dry run with changed roles shows `usersChanged=0` and the start is then refused. The tenant's audit entry shows no sign of it either. Add a count of the listed roles to the totals.
- S9. `roles.ts` reads the template layers with `layersOf`, which connects with the process's default role. The rest of the restore names `admin` each time. In the staff app and its worker the default is `admin`. The command (`tools/tenant-restore/cli.ts`) sets no role, so there it is `client`: the staff tool opens a client connection, and where only the admin URL of the platform is set the count of every tenant with a pin fails. Read the layers with the admin role. Not shown by a run.
- S10. `webhook_endpoints` is kept too and binds a role (`role_id`). Such an endpoint gets the wider role back like a key does. The role is listed, so the review is asked, but the entry can read `apiKeys: 0, portalUsers: 0` while an endpoint holds the role. Count the endpoints as well, or say in KR3-26 that the counts leave them out.

Notes:

- Note 22. The compared value leaves out the role's audience. A role that is a portal role now and was a member role at the point (or the reverse), with the same rules and no grants, is not listed. The audience of a live role cannot be changed, so this takes a role removed and made again under the same id, which the format allows for a tenant's own role (configuration.md 6.1, 6.3). Far-fetched; closed by adding the audience to the compared value.
- Note 23. KR3-26 says what is not covered, and that is true. One of the named cases is a real right for members: a data source limited to roles is refused on the server to others, so a data source that named a role at the point serves it again and no list shows it. The same kind: a link rule (`via`) whose field pointed at another type then.
- Note 24. What is reviewed is the role's id. Between the dry run and the start the live role, or the number of keys and portal users bound to it, may change again and the start is still accepted; what comes back is the same in every case. Between the real run's count and its swap nothing is counted again, as for the users of `tenantRolesChanged`. A real run that was already past its count when this code arrives is not checked for roles.
- Note 25. `roles.ts` has its own canonical text and its own comparison. `@erp/config` exports `roleDefChanged` for exactly this ("the publish and upgrade checks and later readers use this one helper"). The two agree today.
- Note 26. A snapshot that cannot be read lists every live role but cannot name a role only the snapshot has. The running app reads the document with the same code, so such a role gives nobody a right after the swap either.
- Note 27. The test `role-definitions.test.ts` proves the finding's own scenario end to end with the real `roleAccess`: a cut role with its key, a removed role, a role changed only by a field's tag, a portal role, the role that is the same and the role made since, the refusal without the confirmation, the rights after the run, and a role cut after the dry run with and without the confirmation. The exact comparison of the list also proves it holds only the id and the two counts. It does not cover: a dry run's report without the list, a side that cannot be read, a tenant with a template pin (every publish has `pins: []`, so the layers are never read), the row form of the configuration, and the command.

Not checked: any run (the new test, the other restore suites, `pnpm verify`, `pnpm check`). In particular not whether an older restore test changes a role after its capture and starts without the confirmation; such a test is refused now. No plant, so it is not shown that the test fails without the code. The command's path and its environment. Whether reading an old snapshot's formulas for the tags can throw. The builder's report file, which this commit does not change.

## Closing 9

Scope: commit e7df0f29d (the answer to Closing 8) and the merge a6534e0cb of main fccd63fb6 (base 3ba862cac). Read only. No test was run and no database was used.

Verdict: approved. No must, no should.

1. The points of Closing 8.

- M8-1, closed. `docs/RUNBOOK.md` step 4 names `roleDefinitionsChanged`, says that each role comes back as it was at the point and what the three counts are. Step 5 asks for the confirmation for users and roles, says when a run ends `failed` with the same code and that a new preview is then needed. The text matches the code.
- S8, closed. `reportTotals` carries `rolesChanged`, so the audit entries and the command's line show it. The one older test that compares the totals uses a partial match.
- S9, closed. The template layers are read with `platformApi('admin')`, like every other read of a run. No call in `roles.ts` falls back to the process's role any more.
- S10, closed. Endpoints that are not disabled are counted as `webhookEndpoints`; the table has `role_id` and the status values `active`, `paused`, `disabled`. KR3-26, design 2.7 and 3.3, the threat model row and the runbook name the third count.
- Note 22, closed. A role whose audience differs, or that is gone live, is listed before the definitions are compared. The test has such a role (removed and made again under its id as a portal role).
- Note 25, closed. The comparison is `roleDefChanged` of `@erp/config`; the module's own canonical text is gone.
- Notes 19 and 20, closed. The report now says that the restore takes members before invitations and the deletion the other way round, that only a check keeps them apart, and that today only the rollback of an upgrade passes an expected version.
- Note 23 is now said in KR3-26 (a data source limited to roles, a link rule).

2. What the new `roles.ts` could have opened, and did not.

- The audience check uses the ids as stored on both sides and lower-cases them only afterwards, so a lookup cannot miss by letter case.
- `roleDefChanged(then, now, …)` gets `before` from the snapshot and `after` from the live side, each with the schema of its own side. The schema is worked out once per side, which is right: it depends on the side only.
- An unreadable side: with the snapshot unreadable every live role is listed; with the live side unreadable every snapshot role is listed (the comparison is not reached); with neither readable the list is empty, as before. A connection error is still thrown. The test now has these three cases.
- The definitions are now compared outside the `try`. That matters only if building a schema could throw the format error; I found no throw there (see what I did not check).
- A pin without a template version still ends in an error, as before.

3. The merge a6534e0cb. No line of either side was lost. The merge differs from the branch only in the 2,231 files main changed and from main only in the 47 files the branch changed. Four files were changed by both (`autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`): every added line of either side is there, no removed line came back, and the merge adds no line of its own. Main brings the advertising packages (`packages/ads`, `ads-text`, `ads-wire-google`, `ads-wire-microsoft`), an AI task for ad texts in `packages/server`, one feature key and archive files. It brings no SQL file, no migration, no tenant table, no change in `packages/db`, `packages/records` or `packages/server-admin`, and no new code that writes tenant rows: `writeAdTexts` takes the tenant's handle only for its id and says itself that it writes no tenant row.

Still open from Closing 8, as notes only: note 24 (the live role or the counts may change between dry run and start; nothing is counted again between the real run's count and its swap) and, of note 27, two cases the test does not have: a dry run's report without the list, and the command.

Not checked: any run (the changed test, the other restore suites, `pnpm verify`, `pnpm check`). No plant, so the report's sentence "red on the code before" is taken on trust. Whether building a schema for the tag rules can throw on an old snapshot was read only in part. Main's 2,231 files were searched for database code and writers, not read; its test files were not looked at.
