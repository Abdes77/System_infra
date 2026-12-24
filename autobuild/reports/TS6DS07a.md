STATUS: DONE

# TS6DS07a · The runner, from scheduled to ready

Verify: exit 0
Verify time: 1681 s

(This was the second full run: `Test Files 1822 passed | 27 skipped (1849)`, `Tests 72903 passed | 50 skipped
(72953)`; typecheck, lint and check ok. The first was red in one file this change cannot touch, see Findings. The
sources were the same in both runs.)

## Done when

- **`pnpm test packages/db/test/copy/runner.test.ts` passes**: `Tests 57 passed (57)`, on `scratchMulti('runner')`.
  By item of the brief:
  - *Scheduled to ready while the tenant writes*: rows in every copied table, a writer that saves through
    `commitChange` as the client and makes and deletes records; after a final round every copied table is equal.
  - *Each code with one planted cause*: 25 cases for the 9 codes, most of them for both databases or several
    states. Each ends `failed` with exactly that code, `stats` empty and the target's hosting row as before.
  - *Killed and started again*: in the checks (state still `scheduled`), in the bulk copy, in a round (cursor
    unchanged), and between the state and the hosting row.
  - *Two runners*: the second ends with one line, `db.move_busy`; the first finishes its unit.
  - *`db:online`*: with its lock held the move is refused; one that starts during the copy is refused itself.
  - *`db:logs switch`* stopped between two batches: `scheduled` with `tool_running`; after its end the next run copies.
  - *App role on the target*: `TENANT_NOT_HOSTED` for a write and a read.
  - *A row of last month* is in `tenant_time.audit_log_v2_y<month>` on the target.
  - *A lane lost in the middle of a batch*: cursor and stats as before, no row on the target; the next run copies
    it. A second case: the same run opens new lanes and goes on.
  - *Raised epoch, horizon of 13 days*: `ready` goes back to `copying`, a new horizon, counts at 0. 11 days: no.
  - *An online pass past its limit*: `ready` without `passAt`; the next call repairs the planted row.
  - *Generated table and the lock of the phase*: two runs answer `copying` with `lock_busy`; after the release the
    tenant reaches `ready` with the table and its row. The wait is shortened through the third argument of `runMove`.
- **Platform connection cut during a copy**: the target has rows of exactly the tables in the saved `done` list and
  none of a later one; a second runner finishes and both sides are equal. **Client URLs missing**: refused at the
  start, the line names the two variables. **Password changed while the old credential is kept**: the lanes open.
- **No URL or password**: a wrong password for the target and for the platform; the whole `util.inspect` of the
  error, the lines and the column are clean. After every case all lines are searched as well.
- **`pnpm test packages/db/test/copy packages/db/test/write-path`**: 381 of 381. Slowest case 3.5 s alone, 3.8 s in
  the first verify run, 3.3 s in the second.
- **typecheck, lint and check**: part of the green verify above.
- `ps -ef | grep -c "[v]itest"` prints 0. One process was still listed right after verify and had ended by itself
  seconds later. No scratch database is left.

**Seen red.** With the source changed on purpose and put back:

- without the look at the lock before a commit: "cut in the bulk copy" fails, a further table has rows;
- four faults at once (generated tables counted as missing on a resumed run, `erp:online:meta` not taken, age and
  epoch not looked at): 4 cases fail, those of the generated table, of the kill in the checks, and both of "begins
  again".

`runner.test.ts` was written after the first version of the code, not before it.

## What was built

- `copy/move.ts`: `runMove(moveId, deps, limits)` answers `{ state, next, at, error, refusals, ended }`. `ended` is
  `busy`, `lock_lost`, `stopped` or null. `Move` is what the steps of a run share: row, platform connection, lanes,
  clock, log.
- `copy/preflight.ts`: `movePreflight`, and `HOSTED`, the state table of TS6DS07b as data, for every state.
- `kit.ts`: `moveOf` and `cutRunner`, which ends a runner's platform backend: a kill at an exact place.

Rule 14: nothing generic was written, so no package search was made.

## Deviations:

- Outside "Owns": `open.ts` (platform lane, `withOwner`, a second try on `28P01`), `rows.ts` (`saveError`; `saveCursor`
  can write stats in the same update), `generated.ts` (`lockWaitMs`). `databaseRefusals` got the option `replayed`.
- A resumed run leaves generated tables the target lacks out of its checks, because the replay comes after them. With
  the check a run that stopped on `lock_busy` would refuse itself for ever.
- `erp:online:meta` is held over the checks too, not only while `copying` is stored.
- "The window opens within the hour" gives one online pass in that hour, not one every 10 minutes: a pass reads
  every row of the tenant. A reviewer who reads the brief otherwise changes `passIsDue`.
- A pass, and a round in `ready`, is also stopped 2 minutes before the window; a call later than that copies nothing
  and answers `next: 'window'`.
- `error` can also hold `parts_busy` (a lock kept a dated part from being made, 5 tries), `client_urls_missing`, or the
  code of an error nobody foresaw, which is thrown as well.
- The reasons are in `docs/DECISIONS.md`.

## Findings:

- **First full verify: exit 1 after 1700 s.** 72,896 tests passed and one suite failed:
  `packages/records/test/index-plan.test.ts`, `HookTimeoutError: Hook timed out in 30000ms` in the `beforeAll` that seeds
  3,000 records. It imports nothing of the copy, uses another database, and began 1.7 s after `runner.test.ts` had
  ended. Alone it passed (91 of 91). The second full run was green. Why the seeding was slow was not looked into.
- For TS6DS07b: `openCopySide` is called with one lane here; the window needs four. Only the target's commits look at
  the lock; the window also writes the source's hosting row, so it needs the same there. The check of the client's
  URLs runs in `scheduled`, `copying` and `ready` only: a run that finds a tenant read-only must not stop on it.
- For TS6DS07d: `runMove` does not look at `abort_requested` yet.
- For TS6DS08b: only the bulk copy yields after `sliceMs`. An online pass can take 30 minutes in one turn, in which
  `--watch` does nothing for another move whose window is due.
- `online_step_running` ends a scheduled move as `failed`, as the brief says, though the cause goes away by itself; staff
  then have to schedule it again with a new notice.

Skipped: none.
