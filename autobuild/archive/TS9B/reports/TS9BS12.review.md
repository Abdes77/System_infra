# TS9BS12 review

## Found and fixed

1. **Medium: the swap could deadlock with `totals.plan`, and the restore could end `failed`.**
   The step takes the totals lock before the outbox step, on the ground that upkeep holds the lock and its event together.
   The other order exists too: a job run locks its event before its change begins (`doneAlready` in `packages/jobs/src/run.ts`),
   and `totals.plan`, started by `config.published`, then waits for the totals lock (`wait`). With a publish after the restore
   point the job held the event and waited for the lock of the swap, and the swap's outbox step waited for the event.
   PostgreSQL ends one of the two. In the new test it was the job; it can also be the swap, whose run then ends `failed`
   (nothing live changed).
   - Reproduced first: the new test failed before the repair.
   - `packages/server-admin/src/restore/swap.ts`: `lockTotalsAndEvents` takes the lock and the rows the outbox step sets
     aside together, and waits for either only while it holds neither (savepoint, `skip locked`, try again after 50 ms).
     No single order would do, because a later change of `totals.sync` takes them the other way round. The outbox step, its
     condition (now one constant) and the order of the steps are unchanged.
   - Test: `restore-loop-race: a job that holds its own event while it waits for the lock, ...` in
     `packages/server-admin/test/totals-lifecycle.test.ts`. It imitates the job with the real `recordEventDone` and
     `lockTotals`; it does not run `totals.plan` itself.
   - One line in `docs/DECISIONS.md`.

## Not changed, for later steps

- Low: the report's "Left open" on the adoption of a tenant without a state row, and its revert, is right: stored totals would
  miss records there until `totals.check` or a staff rebuild. The brief wants every such way to end in `rebuildRollups` or
  to be safe; this one is neither. `packages/db/src` is frozen for this step and the feature starts off. TS9BS19 should put it
  in the runbook: finish `0250_records_split` before the feature is switched on, rebuild a tenant's totals after a revert.
- The swap now tries again while any job holds one of the events it sets aside, where it waited before. The transaction limit
  bounds it as before (`needs_command`).

## Checked

- Diff, brief, `sync.ts`, `maintain.ts`, `switch-off.ts`, `directory.ts`, `answer.ts`, the jobs `totals.sync`, `totals.check` and
  `totals.plan`, `restore_swap`, the write path and the job runner.
- The ways a record changes without a change-log row: the list agrees with my own search of the writers and the event topics.
- The retry after `TotalsBusy` ends; new rollups start from the horizon read inside the swap; the audit detail holds counts only.
- Tests: each tag proves its sentence; the exception for `totals_rollups` in `swap.test.ts` is replaced by its own checks.
- No copied file, no secret, no new screen. No frozen contract file was changed.

## Commands, after the change

- `node autobuild/steps/ts9b-checks.mjs cases s12`: ok; with `legacy`: ok.
- `pnpm test packages/server-admin/test/restore packages/server-admin/test/export-delete packages/db/test/tenant-tables.test.ts tools/rehearse`:
  26 files, 234 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` (`swap.ts` is outside the folders of section 3 of the common file): first run green, 57,957 tests passed,
  48 skipped.

Verify: exit 0
