# TIMPS after S12a, third independent review on Fable

Commit reviewed: `d19d0b1263` (worktree `fable-review`), the change `git diff 62c187dab8 d19d0b1263 -- packages`.
Reviewer: an agent that did not see the work. Nothing was repaired, nothing committed, no existing file changed.
The builder's account `autobuild/reports/TIMPS-after-S12a.md` was read after the source diff had been read, and before the tests were run.

Scratch tests left in the worktree (new files only):

- `packages/server/test/intake/fable3-room.test.ts`: `R1` to `R4` green, `R5` red (finding 1).
- `packages/server/test/intake/fable3-load.test.ts`: `K1` to `K4`, all green.

Run, each file alone: `pnpm test packages/server/test/intake/<file>`.

## Examined:

Read in full: `intake/{known,held,room,load}.ts`, `jobs/intake-load.ts`, `jobs/intake-run.ts`, `usage-sweep.ts`, the diff of the three test files. Read as far as the change leans on it: `prepareBatch` and `preparedOf` of `hand-over.ts`, `prepareRow`, `contentHash` and `outcomeOf` of `rows.ts`, `setLinks` of `settle.ts`, `readPreview`, `showsOf`, `shownCounts` and `runsShown` of `preview-read.ts`, the part of `jobs/intake-sweep.ts` that asks and ends runs that stand still, `cancelRun` of `store.ts`, `jobEvent` of `@erp/jobs`, `withDefaults` of `@erp/records`.

The older scratch files at this commit, one at a time: `fable-load.test.ts` 6 passed (`A1`, `A1b` and the four others), `fable-hidden.test.ts` 1 passed (`P1`), `fable2-load.test.ts` 3 passed (`L1`, `L4` and its control), `fable2-quota.test.ts` `QA` passed and `QC` failed. `QC` no longer fits the code: it expects the end after one run of the queue, and the load now waits 30 seconds first. `R1` is the same case with the wait ended, and is green.

### 1. `known.ts` and `held.ts`

- **Can a link say more than the record holds:** no way found. A row of pass 2 gets a hash only when both its writes are known, both are whole, and no pass before told a value left out (`known.ts:204-208`). A pass 1 that was refused or is not `written` in this run gives no hash. Tried, on a table that points at itself: a field read-only only while pass 1 writes a new record (`K1`), the parent read-only only while pass 2 writes (`K2`), a field read-only only while pass 1 updates a record (`K3`). Each time: no hash, `field_not_writable: 1`, the same file again is `update`, the other row `unchanged`.
- **Is a right blamed falsely:** no. An edit by a colleague between the two passes is taken back before pass 1 is compared: hash, no issue, `unchanged`, the edit stays (`L4`, and `K4` for updated records, where the colleague changes the very field the file sets). The link's version stays behind the record's, so a changed file later is still `changed_here`; by reading `setLinks`.
- **The default on a create** (`held.ts:60-63`): a field is taken out of what the create "set" only when it has a default, and is named only when the record, as the create left it, differs from the row. It can differ only for a value the store did not write. `L1` green. The builder's table of all field types on both storages shows no type that is read back in another form.
- **Does anybody see more:** no. Only records `getMany` answers with the owner's rights of now are compared, only fields writable now are in the cells, the pass 1 write is looked up by run, table, row and key inside the tenant, and the issue is a code and a field key.
- By reading only, not new: a row of pass 2 holds pass 1 against the cells of a create, also when pass 1 was an update. That is a subset of what the update handed over; a field the update emptied and the store left is told at the settling of pass 1, which blocks the hash.

### 2. `preview-read.ts`

The counts of a preview whose plan version is not the project's are shown with no plan: `totals` empty and `clears` empty, as `runs.get` does. `P1` and the builder's test are green. What else the answer names comes from the plan of now with the rights of now (`needs`, `foreignCurrencies`), from the person's own file (`noHome`, the unused columns) or is a number. Examples are read only for a current preview. Nothing found.

### 3. The wait

- **Hang:** the count and the event due in 30 seconds are one commit, and a turn that finds the wait not over writes nothing and leaves that event in the queue. `R1`: through the real queue a load beside four rows nobody writes waits once, has one event, then ends `done` with both records. `R3`: the same event delivered twice changes nothing. The one way to a standstill is in finding 1b.
- **The sweep:** every wait moves `progress_at` and clears `asked_at`; the sweep asks after an hour and ends after 8 days. Builder's test, and by reading.
- **Twice, lost or doubled rows:** a wait hands nothing over and writes no row of the ledger. A turn that settles the batch before and then waits counts it once and clears `batch_import_id` (`R3`: `done: 1`, place unchanged, then 3 written rows, 3 links, 3 records). Two turns at once: the second is `Overtaken`, then `waits`.
- **Cancel:** `R4`: a waiting load is cancelled at once by its own event; the waiting event does nothing afterwards.
- **Waiting for each other:** a load that waits has no rows in the queue (its batch before is settled before the next is prepared), and `records.importStart` never waits, so no two can hold each other. `R2`: two loads of 2 and a colleague's import of 2 under a limit of 5 end as one `done`, one `quota_exceeded` after one wait, 4 records, no row twice.
- **Other tenants and members:** no sleep, no lock; the turn ends and the queue is free. Every statement names the tenant. The end of another import does not wake the load (`loadOfImport` knows only its own batch), so it is the timer alone.
- **`quota_exceeded`:** only when the records that exist plus the batch pass the limit, asked before every wait; that is true then. Rows that wait only make it wait; after 40 waits `stalled`.
- **The limit:** `isEnough` is the sum of before with more counted (`upsert` of others), so it is no looser. The updates of a load were not counted before either.
- **The count:** `countRecords(tenantId, await defaultSchemaOf(tenantId))` is the call `measureTenantUsage` makes with its defaults, so the number is the same. What no longer happens: the day's usage row is not rewritten at every batch, so `quota.used` and main's own check are as fresh as on main, no fresher.

### 4. The tests

The two older quota tests ("holds for several loads ...", "counts what an import that waits ...") got one line each, `wakeWaiting`, which asserts that exactly one event of the load waits and whom it names, then runs it; what they expect at the end is unchanged, and the second asserts the count once more. "is counted anew ..." is new in this range. `preview-procedures.test.ts` follows the new 16 seconds. `load-once.slow.test.ts` runs seeds 1 to 3 unless `KIMP4_SEED` is set. No `skip`, `only` or `todo`, no expectation removed. No contract file and no migration in the range.

## Findings:

### 1. SHOULD (low). Whether an event ends a wait is decided by the worker's clock alone

File: `packages/server/src/intake/load.ts:130-134` (`nextWait`), used at `packages/server/src/jobs/intake-load.ts:139-141`.

a. A second event of the load between 15 and 30 seconds into a wait counts as a wait and queues an event of its own:

1. A load waits at 0 s; its event is due at 30 s.
2. Any other event of the load comes at 15 s: `times` 2, a second event due at 45 s.
3. The first event comes at 30 s, 15 s after the last wait began: `times` 3, an event due at 60 s.
4. From then on two events 15 s apart, each starting the next: the 40 waits are over in 10 minutes, not 20.

Shown by `fable3-room.test.ts` `R5` (red: `times` 3 and events due at 45 and 60 s, where the account says "no count and no second event"). A third row cannot start. No source of such an event was found in normal work (the sweep asks only after an hour, a cancel ends the load), so this is rare.

b. By reading only. The event is due by the database's clock, the turn compares with the worker's. On a worker more than 15 seconds behind the database the event that ends the wait is taken as `waits`: nothing is written and nothing queued. The load stands until the daily sweep asks it, counts one wait and stands again.

Nothing is written wrongly in either case. Smallest repair: put the number of the wait into the event (`{ runId, wait: times }`) and let the event that names the cursor's `times` end the wait whatever the clocks say; an event without that number counts only once the whole waiting time is over.

No other finding. No fault of main was met in this reading, so `main-faults-3.md` was not written; M1 of the second review (records quota, SHOULD, low) stands as it was.

## Not examined:

- Everything outside the range: the first two reviews stand for it. Undo (TIMPS2), screens, `tools/`, `autobuild/`, `.env.example`.
- The full suite, `pnpm verify`, typecheck, lint, K1, K2, KIMP4, KIMP5: not allowed here. `review-load.test.ts` itself was not run, nor any builder's test taken out to see it red.
- Two worker processes at once, and the production runner taking a delayed event: the wait was ended in the trials by taking the event out of the queue and running the turn with a clock at its due time.
- How long an import that stays `queued` without its event keeps loads near the limit ending `stalled`; the cost of one count of every record type and one prepared batch for each wait in a large workspace (the builder names both).
- A field with a default on a table that points at itself, emptied by an update: by reading only.
- Whether the text a person reads for `stalled` fits a load that waited for room.

## Verdict:

No MUST. One SHOULD, low, which can wait for S13a.

The three points the second review asked for are repaired and hold: on a table that points at itself each pass is judged against its own write, with no false issue and no hash too many in four trials; an outdated preview names no field; a load waits for rows that may never be written instead of failing, cannot hang in normal work, is left alone by the sweep, writes every row once, holds nobody back, and still ends `quota_exceeded` only when the records that exist leave no room. The count is the one of the daily measurement. No existing test was made weaker.
