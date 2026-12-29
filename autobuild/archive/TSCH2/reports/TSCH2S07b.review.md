No changes needed.

I changed no code, test or document, so, as `autobuild/steps/TSCH2-common.md` says for that case, I did not run the full `pnpm verify` again. The line `Verify: exit 0 in 1371 s` is the builder's; I did not reproduce it. My own runs are below.

**Order of reading:** my first command ran the diff without the path filter. Its output was cut to its start and end and showed nothing of the builder's report; I did not open the rest. I opened the report after the code review, the trial and the test runs, but before this file was written. The builder's new lines in `autobuild/FINDINGS.md` I saw earlier, before the trial.

## What I checked, by reading

- **Place of the lock:** in `swapChange`'s `apply`, so in the swap's own `commitChange`; after the applied-row check and the `records_copying` refusal, before `stagedTables` and `RESTORE_SWAP_SQL`. `restore_swap` is volatile plpgsql at READ COMMITTED, so its deletes take their snapshot after the lock is held and see a hold committed before it.
- **Names:** from `ctx.manifest` only; the catalog answers which exist live and quotes them; the tenant id is a parameter. No schedule-specific branch and no second lock in the generic swap.
- **Lock order:** while the swap waits for the settings row it holds only the run's advisory lock and the shared records lock, which other writes share.
  - `writeHold` (`bookSlot`, the Calendly events), the sweep, `chooseCalendar`, `connectCalendly`, `setScheduleSettings` and `bindSchedule` take the settings row before any other row the swap replaces.
  - A job's `ctx.commit` locks its outbox event after `apply`, so the settings row comes first there too, as in the swap.
  - `setHoldState` and `writeHoldEvent` take no settings lock, and what they hold (`schedule_calendars`, `keep`) the swap never wants.
  - I found no deadlock.
- **Scope:** the swap's steps, counts, audit detail and replays are unchanged. `packages/db/test/schedule-tables.test.ts` has exactly one line replaced (`1 1`) and its comparison stays exact. No frozen contract file changed, no file was copied from elsewhere, no applied migration was touched.
- **Tests:** the three cases share one tenant and one dry run and call the real `writeHold`. Case 1 waits on `pg_locks`, not on a timer of its own, and also asserts that the swap had written no tenant table while it waited.

## What I ran

| Command | Result |
|---|---|
| `swap.test.ts` with the call of `lockBeforeSwap` removed | case 1 fails: `schedule_holds` has 2 rows where the snapshot has 1 |
| `pnpm test packages/server-admin/test/restore packages/db/test/tenant-tables.test.ts packages/db/test/schedule-tables.test.ts packages/server/test/schedule` | 33 files, 470 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `pnpm check:db-access` | exit 0 |

In the trial cases 2 and 3 failed as well. By the builder's report that is because the failed case 1 leaves its run open, so the trial proves case 1 only. `swap.ts` was put back from a copy; `git status` shows no change of mine under `packages/`. I did not measure the swap file's time before and after; `before 21.2 s, after 29.5 s` is the builder's.

## For the chain session (read in the code, not reproduced, not repaired: outside this step)

- Low: a `schedule.holds.sweep` that planned its work before the swap and waited for it does not fail closed as `writeHold` does. It ignores that its settings lock found no row (`packages/server/src/schedule/sweep.ts`, `apply`) and goes on with its old plan by booking id. If a booking's record was cancelled after the restore point while its hold was still `confirmed`, the sweep can cancel the restored hold although the restored record is live again, which frees a booked time. This step did not cause it. A repair would be to stop the run when the lock finds no row.
- `TSCH2-07b-2` and `TSCH2-07b-3` of the builder match the code as I read it.
