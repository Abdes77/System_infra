# Keeper repairs 3: two faults of the tenant restore

Branch `claude/keeper-repairs-3-c`, from main 615c860cc. Design: `docs/DECISIONS.md` KR3-1 to
KR3-20. Causes: `autobuild/FINDINGS.md`. No migration.

## Fault 1: a version came back (need A12-54-3; orders 319 and 350)

- **Reproduced** on main's code (`packages/server-admin/src` of 615c860cc under the new test
  `packages/server-admin/test/restore/record-version.test.ts`): 6 of 8 cases red. After a restore:
  `held {"version":3,"text":"changed once"}, restored {"version":2}, changed by somebody else
  {"version":3}`, save `accepted`. After the undo: `held {"version":4,"text":"after the restore,
  again"}, undone {"version":4,"text":"changed twice"}`, save `accepted`. Green on main too: the
  control without a restore, and the save of another field (it guards KR3-4).
- **Cause**: the swap copied the snapshot's rows with their old `version`.
- **Repair**: under the tenant's exclusive records lock the swap reads the greatest version per
  table (live, and given by earlier swaps, from their audit entries) and gives every row put back
  one above it and above the greatest restored. The undo is the same swap. The entry
  `tenant.restore.applied` names the number per table (`versions`); no history row is written.
- **One version is used per restore, no range**: the eraser's step of 1,048,576 (order 310) is not
  needed for a restore.

## Fault 2: begin time taken for commit order (order 334; TWS11-S05d-1)

- The code the finding names (`packages/server/src/knowledge/restore.ts`) is not in main, only on
  `claude/final-build-tws11`. Main had the same mistake in two other places, repaired here; the
  hook of that track gets the step it needs and must be moved to it there (`FINDINGS.md`).
- **Reproduced** on main's code with `commit-order.test.ts`: 5 of 7 cases red. A change that began
  before the restore point and committed after it is undone, but its pending event stayed pending
  (its mail would go out) and its invitation went on working; preview and restore both. The three
  hook cases are red because main has no step in which a hook can read what was in force; they
  show that audit rows by time name `open` as last where `strict` was committed last.
- **Repair**: the restore point is the snapshot: what had committed by then. An event or invitation
  is after it when its time is after it **or** the snapshot does not hold it (`point.ts`, used by
  the swap, the preview and the sign-in plan). A replay hook has a step `before`, run under the lock
  before a row is replaced: the live rows are the outcome of the true commit order.
- **A change that straddles the point is undone whole.**

## Existing tests that changed, and why

- `swap.test.ts`, `other-tenants.test.ts`, `import-schedules.test.ts`,
  `tools/rehearse/tenant-restore.ts`: the column `version` of the raised tables is no longer the
  snapshot's; every other column still is, and the exact new number is asserted instead.
- `swap.test.ts`, `imports.test.ts`, `totals-lifecycle.test.ts`: the list of built-in steps begins
  with `records.versions.raise`.
- `swap.test.ts`, TSCH2S07b and TSCH2S08b: a booking begun during the swap now waits before it reads
  anything and is answered `schedule_slot_taken`; it was ended by `schedule_not_bound` (KR3-6).
- `totals-lifecycle.test.ts`, the job that holds its own event: the job begins before the swap (one
  that begins later now waits before it holds anything; that order is run too).
- `packages/server-admin/test/logs/restore-both.test.ts`: its events "before the point" were written
  after the capture with an early time, which is what a straddling change looks like; they are now
  written before the capture. The assertions are unchanged.
- `packages/server/test/isolation/tenant-restore.test.ts`: `applyTenantAccess` lost its parameter
  `at` (two calls). The assertions are unchanged.
- No frozen contract test changed.

## The keeper's five points (after the design)

- (a) The number lives in the audit log, member `versions` of `tenant.restore.applied`; the log is
  never rewound. A client that remembers everything it read walks restore, restore after it,
  restore to before the first record, new records, first point again: no version came twice
  with other content (`after-restore.test.ts`).
- (b) A record nobody changed jumps too: 409 `CONFLICT` with the current record, same values; the
  save works after a new read (same test, over the API). In the runbook, step 9.
- (c) History has a gap and pages over it, also after a restore to after and to before the jump
  (same test); readers in KR3-17.
- (d) Lock order: KR3-13 and the head of `swap.ts`. A save against a swap held open:
  429 `TENANT_BUSY` at its own limit (5 s in the API; 500 before KR3-23), nothing saved; released
  earlier: 409.
- (e) The new `versions` was shown to readers who do not get the counts beside it. Repaired
  (`COUNTS_OF_ALL`), with a test in `packages/server/test/procedures/audit.test.ts`.

## What the independent review found, and the answer

Review: `autobuild/reports/keeper-repairs-3.review.md` (findings, plants, what was not checked).

- M1 (must), repaired: import schedules, playbook sections and website sources are deleted for good,
  so their last version was in no table and came back. The swap now also counts the version named
  by the entry of the change that deleted the row (KR3-18). `knowledge.source.remove` names it from
  now on (`packages/server/src/knowledge/sources.ts`, one line). The new case is red without it.
- S1, repaired in the swap: it waits 500 ms at a time for writes under way, so it does not hold up
  later saves (KR3-14). A save that passes its own limit while it waits is answered `TENANT_BUSY`
  since the keeper's second message (KR3-23).
- S2, repaired: point (e) above. S3: tests added, except for `undoAt` (a try of the swap begins at
  most 500 ms before it has the lock, so the two clocks no longer differ in a way a test can see).
- S4, repaired: only the record table in use is raised (KR3-19). S5: KR3-2 says it now.

Later rounds:

- Second round, S2, repaired: only the wait for the records lock is tried again, not any 55P03.
- The whole suite found what neither the review nor I had run: the source guard
  `tenant-access/logged.test.ts` was red from dd74233f3 to 8b08eda1b, because `swap.ts` named the
  opener in a type. Repaired in d4e1ee35b; the guard is unchanged.

## The hook lines TWS5 and TWS11 must change

`FINDINGS.md`, the entry of order 334, names the lines, the step `before` that replaces them and a
test they can run. Their branches were not touched.

## Deadlocks (the keeper's question from T15D; KR3-20)

- A save, a job or an import cannot meet the swap in a deadlock: it takes the records lock before
  its first row. Run in both orders of two records (`swap.test.ts`).
- A tool of the migrator takes no such lock. Reproduced: the run ended `failed`, `internal`; nothing
  was lost. Now the swap is rolled back and tried again. Red without the repair.
- The lock order to cite: `docs/ARCHITECTURE.md`, "Restore one tenant".

## The keeper's second message: the small gap, the 500 and main

- **Settings with a fixed key** (KR3-21): a settings row a restore took away and somebody made again
  began at version 1, so a save from before was accepted. Now the restore leaves its empty form at
  the new version. Red without it. No migration.
- **Still open, found by the review** (KR3-24): a record made after the point under an id its caller
  chose, and made again under that id after the restore, begins at version 1. It needs a migration,
  the record store's create and a contract clause; shown red by
  `autobuild/wip/restore-chosen-id.test.patch`.
- **Website sources removed before this repair** (KR3-22): the source came back at a version it had
  had, so a stale removal of it could be accepted after a few changes. Their audit entries are
  counted instead: 7 where it was 2 in the test, which had versions 1 to 4.
- **The 500** (KR3-23): now 429 `TENANT_BUSY`, only when the save was still waiting for the lock,
  and only in the client, portal and key APIs.

- **Order 452** (KR3-25): the preview never showed a name or an e-mail address, only user ids. New
  list `access.membersGone`: those of `membersNotRestored` that no option gives back.

### The merges of main (60cd040ec, then 72a6fb265)

- In conflict: `autobuild/FINDINGS.md` and `docs/DECISIONS.md`, both sides kept whole; the entry of
  repairs 1 that called need A12-54-3 open now points to the repair. Compared with main afterwards
  (order 250): the only lines of main that are gone are sentences this branch rewrote in
  `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md`; every file only main changed is main's.
- New tenant tables: none. Main brings platform migrations only (3900 to 3902, 4100, 4101), so no
  table was added to the ones that get the one version.
- New writers of tenant rows: one, `setRecordOwner` (`packages/records/src/store/owner.ts`, 163). It
  goes through `commitChange`, so it takes the records lock before its first row, and refuses any
  version but the stored one. Two cases in `record-version.test.ts` show both. It changes one
  record, so KR3-20 holds as it is. The finder and the advertising staff procedures write platform
  tables only.

## The merge of main 3ba862cac (bundle 1 and the keeper's repairs 4)

No line of either side was lost. Looked for again, as for 163:

- New tenant tables: none. New migrations: none.
- New writers of tenant rows: none. The changed staff procedures (e-mail pause, overrides, presets,
  trials, retention, deletion) write platform rows, which a restore leaves alone.
- `rollback` of a configuration takes an `expectedVersion` now. Today only the rollback of
  an upgrade passes one, read in the same call. Checked all the same: the swap publishes the restored configuration above the
  greatest version the tenant ever had live (`config.republish`), so an old number is refused
  (`stale_base`). Covered, nothing to change.
- The new lock order of staff changes (`tenant-lock.ts`): the restore's change of the sign-in rows
  touches no platform row. It takes members before invitations, the deletion the other way round,
  so the two could wait for each other; only the rule that a tenant with an open restore is not
  deleted keeps them apart (a check, not a lock). At worst one of them ends with a deadlock error
  and runs again. For the keeper: name `applyTenantAccess` in `tenant-lock.ts`. Read, not run.

## C-4: a role comes back as it was at the point (board order 562, KR3-26)

- **Fault:** a role cut down since a restore point got its old rights back, also for the API keys,
  portal users and webhook endpoints the restore leaves bound to it. No list named it and no
  confirmation was asked.
- **Repair:** the dry run lists every role that comes back otherwise
  (`access.roleDefinitionsChanged`, with the number of keys, portal users and endpoints bound to
  it). The start asks `confirmAccessChanges`; the real run counts again and refuses a role its dry
  run did not list. No migration. A preview made before the deploy is refused when a role differs:
  make a new one.
- **Proof:** `role-definitions.test.ts`, red on the code before. With the list kept but its review
  switched off, the start was accepted and the role came back wider.
- **Limits:** a narrowed role is listed too; data sources, link rules and pages that name a role
  are not compared (KR3-26).

## Not repaired

- **A staff member's save held up by a swap still ends as an error (500), not as "busy"** (KR3-23).
  It happens when the save waits for the swap longer than a change may take (5 s in the API; the
  swap of 20,000 records takes about 1.5 s). The staff member sees the page's ordinary failure
  text, for example "The rollback could not be made. Try again."; an upgrade shows that tenant as
  failed in its list. Nothing says a restore is running. **Nothing of that change is written in the
  tenant**; doing it again after the swap works. The staff access log may name the attempt.
- The same for SCIM, SSO, the OAuth callback and the plain routes: the caller gets a 500 and that
  change is not written. A request that makes several changes may have saved an earlier one.
- A record or import schedule made again under an id its caller chose begins at version 1 (KR3-24).
  It is on the keeper's list as a repair of its own.

## Checks on the final code (main fccd63fb6 merged)

Run at a6534e0cb, alone on the machine, on databases dropped and built again (order 413). After it
only this report, the review file and `FINDINGS.md` changed.

| Check | Result |
|---|---|
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 3,831 cases, 0 failed; tables 130 of 130, procedures 306 of 306, jobs 69 of 69 |
| `pnpm verify` | **exit 1**: 110,551 passed, 1 failed, 63 skipped (2,488 files passed, 1 failed, 34 skipped); its typecheck, lint and check steps passed |
| the restore's own suites, once more | exit 0; 21 files, 196 passed |
| `pnpm rehearse:tenant-restore` | exit 0; 20,000 records, real run 8.6 s, swap 1,450 ms (limit 10,000 ms) |
| `pnpm rehearse:restore` | exit 0 |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 |

No whole `pnpm verify` of this branch was green. The last two had one red each, a time limit in a
file this branch did not touch (`FINDINGS.md`):

- at fbaf3fc4e (main 3ba862cac): `export-delete.test.ts`, "archives the record table of the
  tenant's layout only", 5,009 ms with a limit of 5,000 ms. Green in the run at a6534e0cb.
- at a6534e0cb: `packages/ads-text/test/hardening.test.ts`, "letters of another script", 208 ms
  with a limit of 200 ms. New with main fccd63fb6. Green alone, 3 of 3 runs.

The first whole run (1de58de87) had more, repaired or recorded since:

- `packages/db/test/write-path/exports.test.ts`, two cases: this branch's own. The list of what
  `@erp/db` exports did not name the new `isWriteHeldUp`. Added with its reason, reviewed (Closing 6).
- `commit-order.test.ts`, its set-up: this branch's own test. It holds changes open for a whole
  capture, which took more than the 10 s a change may take. The limit is lifted for that hold
  only. A limit of 400 ms put there gives the same failure.
- `export-delete.test.ts`, the case above: 5,014 ms.
- The uncaught error, `window is not defined`: a timer of the Puck editor that outlived
  `packages/builder/test/puck/visual-mode.test.tsx`. Green alone; not of this branch (`FINDINGS.md`).

## Cost and what remains

- Rehearsal with 20,000 records on this machine (one run each): swap 825 ms on main's code,
  1,371 to 1,578 ms with the repair (limit 10,000 ms). The rows are written a second time.
- The tenant's saves wait while the swap runs (before: some went through or failed).
- Nothing was restored in a hosted database.
