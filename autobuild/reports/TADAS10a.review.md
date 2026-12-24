No changes needed.

Review of TADAS10a, `git diff 41395434..76019e44`. No code or test was changed, and no frozen contract file is in the diff.

## What was checked

- **A worker that lost its lease.** Every writer locks the row with `id`, `lease_id` and `status = 'open'` in one statement. PostgreSQL checks these again after waiting for the lock, so a run that was taken, went on or ended gives `lost`. The time of the lease only decides who may take the run, never who may write.
- **Taking, waking, waiting.** `standing()` compared with each row of the brief's table: idle time, waited time and the end of a wait agree. A clock that is behind never takes time off the deadline.
- **A run that hangs.** A lease is always 60 seconds and a wait without an end is always given. Only a caller's far `until` holds a run, as the brief settles.
- **Kill between run and state.** `also` runs in the transaction of the run's row, for a run opened, stored, put to wait or ended. `NothingWritten` rolls the audit row and the event back too.
- **Two at once.** `openRun` against an open and against an ending run; the first insert of the state row; two `replaceSummary`. Lock order is the run first and the state last; no path in the two stores takes them the other way round.
- **Tenant boundary and texts.** Every statement has `tenant_id = $1`. SQL column names and types come from code only. Audit rows, events and refusals carry ids, codes, counts and column names, no value.
- **Limits.** Measured by the database as `jsonb::text`, the form its checks use, with a test on each side. Entries of `media` (Q41.1422) and `pending` (TADAS10c) are ids, codes and a key, so 2,048 bytes leaves room.
- **Honest tests.** Six faults were put into the code one at a time and restored (compared byte for byte): `replaceSummary` on an open run, the ten-minute limit, the run's own mark, the `expected` summary, the edge of 90 days, the stale version. The tests failed each time.
- **Deviations in the report** (version 0 of a patched state row, `started_at` after the latest run, the rollback of a change that writes nothing): sound, and in `docs/DECISIONS.md`.

## For later steps (no fault here)

- `brief` has no size limit in the table or in the store; the step that writes it (TADAS10d) should keep it bounded.
- `patchPlannerState` throws when `pending` would pass 50 entries or an entry 2,048 bytes. In `addCause` (TADAS10c) that would roll back the change of TADS it runs in, so `addCause` has to stay below both itself.
- A worker whose clock is behind by more than ten minutes writes an early `lease_until` and `progress_at`, as the brief settles. The next worker may then be told idle time that did not happen and the deadline moves by it. Nothing is overwritten.

## Commands

- `tada-checks.mjs tests` on the three files: ok, 99 passed. `free`, `scope`, `report`, `verified`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as section 1 of the contract file asks of a reviewer; no code changed after the builder's full run.
