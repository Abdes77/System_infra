# TS6DS07a · review

Verify: exit 0
Verify time: 1693 s

(One full run after the last change: `Test Files 1822 passed | 27 skipped (1849)`, `Tests 72907 passed | 50 skipped
(72957)`; typecheck, lint and check ok. Before it `pnpm test packages/db/test/copy packages/db/test/write-path
packages/db/test/migrate/online.test.ts`: 398 of 398. `runner.test.ts` has 61 cases, 4 of them new; the slowest took
4.3 s in the verify run.)

## Found and corrected

1. **High: of two moves that start at the same time, the second ended as `failed`.** The runner held
   `erp:online:meta` exclusively over its checks and its wait for the owner tools (up to 10 s). The check of another
   move then found the lock taken and refused with `online_step_running`, though no online step ran; staff would have
   had to schedule that move again, with a new notice. The window of TS6DS07b holds the same lock for longer. Now a
   move takes the lock shared and asks for it shared (`move.ts`, `preflight.ts`); `pnpm db:online` still takes it
   exclusively, so each keeps the other out as before. A line is in `docs/DECISIONS.md`. Test: "two moves that start at
   the same time do not refuse each other".
2. **Low: a move waited with `parts_busy` for a part it does not need.** `maintainDatedPartsOn` also answers `skipped`
   for an expired part it could not drop, which a long read of another tenant causes. Only a part that is really
   missing holds the move back now. Test: "goes on when an expired part of the target cannot be dropped now". Also new:
   "tries again when another run keeps the parts of its rows from being made" (that path had no test).
3. **Low: a short network fault ended the run.** A host name not found, a host or network not reachable, and too many
   connections did not count as a lost connection, so a run that opens new lanes every 10 minutes for days ended at the
   first one. They now get the same tries as the others. Test: "a host whose name is not found for a moment does not
   end the run".

The tests of 1, 2 (the first one) and 3 were red before the correction.

## Not changed, for the next steps

- **TS6DS07b** must take `erp:online:meta` for its window shared (`keepOnlineOut` and `letOnlineIn` in `move.ts`), not
  with `tryLock`: otherwise a window and the start of another move shut each other out again.
- **TS6DS07b, TS6DS07d:** a deletion queued while a move is open waits for that move (TS6DS06c), and each later run of
  the move refuses with `operation_open`, as the brief says. Neither goes on until staff abort the move.
- The rule that nothing commits on the target before the lock was seen covers the lanes, so all copied rows and the
  hosting row. The replay of the generated tables and the dated parts use connections of their own. Both only make
  what is missing and may run twice, so they do no harm beside a second runner.
- The limit of an online pass is looked at between tables and batches: the check of one very large table runs to its end.

## Checked without a finding

- The order of the start, and each place where a run can stop: state, hosting row, replay, parts, cursor, ready.
- The horizon, the epoch and the age of a saved copy; the new beginning from `ready`; rounds, passes and their limits.
- Loss of the platform connection and of a lane; `MoveStateError` and `MoveBusyError`.
- The nine codes against the table of the brief, and the hosting pairs against the table of TS6DS07b.
- Errors, lines and the `error` column for URLs and passwords; the second try on `28P01`.
- No test was weakened, no stub was found, nothing was copied from elsewhere, no frozen contract file was changed.
