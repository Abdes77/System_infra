STATUS: DONE

# TS6DS07b · The window, the verification and the switch

Verify: exit 0
Verify time: 1774 s

(This was the second full run: `Test Files 1824 passed | 27 skipped (1851)`, `Tests 73012 passed | 50 skipped (73062)`;
typecheck, lint and check ok. The first was red in one test this change cannot touch, see Findings. The sources were
the same in both runs.)

## Done when

- **`pnpm test packages/db/test/copy packages/db/test/hosting`**: 528 of 528 in the green verify, slowest case 3.8 s.
  The last run of this command by itself was 527 of 528: my own new case "is tried again until it works" failed,
  because after a change of the source it no longer made the source unreachable. I corrected that case; `window.test.ts`
  then passed alone (41 of 41), and the whole set in both verify runs.
  New: `window.test.ts` (41 cases), `switch.test.ts` (63), `runner.test.ts` changed (62). By item:
  - *A write held open across the flip* is waited for and its rows are on the target; a later one gets
    `TenantMovingError`; the tenant's reads and a neighbour's writes go on. At the end of the window every copied table
    is equal, with rows in each.
  - *Each way of giving up*: `type_move_running`, `copy_too_old`, `verify_failed`, `connection_lost` (lanes ended;
    target away), `abort_requested`, a hook with and without a code, `window_lock`, `stopped`, `online_step_running`, an
    unforeseen error, `database_not_active` (part 1 and trigger), `database_in_use`. Each time the tenant writes on the
    source again, the state is `ready` and the code is stored. Most cases then open the window again and end `switched`.
  - *Never opens*: without its notice, 61 minutes late, or with a copy that stays behind (one question a turn; 60 s
    every 2 s by an injected clock). At 59 minutes it opens, and once the copy sees the row it opens.
  - *A case per row of the table*, except `cleaning` and the abort row: `cleaning` is shown to do nothing yet, the abort
    row is TS6DS07d. Wrong pairs: six for each of six states, answered with `not_hosted`, hosting rows unchanged.
  - *Killed between any two parts*: before each of the 7 parts of the window, 2 of the 3 of giving up (the third in
    `switch.test.ts`) and the 9 after `switching`. The next runs bring it to `switched`, with epoch 2. Every run of
    both files also looks at both hosting rows before each part: never both `active`.
  - *Connection cut at the commit of part 4*, by a proxy: after the server committed, the run goes forward and does not
    repeat the part; before, the part is repeated; while the platform is away no hosting row changes.
  - *A cached route, an old feed cursor, region, sequence, a target set to `draining`*: covered in `switch.test.ts`.
  - *`rebuildPointers`* only after the switch, for both roles, both again after a throw. *Hooks*: order, arguments and a
    throw at each of the three points.
- **typecheck, lint and check** pass: part of the green verify.
- `ps -ef | grep -c "[v]itest"` prints 0; no scratch database is left.

**Seen red.** Eight faults put in on purpose, one at a time, each made at least one case fail: no look at the lock
before a commit on the source; none on the target; the source's row read without the lock; the target not shut before
the source opens; the epoch raised instead of written; an unknown outcome taken as a refusal; no second look at the type
moves; no second check before the window. This was done before the last change of the source (`onSource`, a connection of
its own for the source's hosting row) and not repeated after it.

## What was built

- `window.ts`: when a window opens, the window, `giveUp`. `switch.ts`: parts 1 to 6. `hooks.ts`: the types and call points.
- `move.ts`: `runMove` goes on to `switched`; `goOn` is the table of the brief.

Rule 14: nothing generic was written, so no package search was made.

## Deviations:

- Outside "Owns": a new file `turn.ts` (helpers the three files share), `hosting.ts` (`readSettledHosting`),
  `preflight.ts` (`fitsHosting`; `runningTypeMoves` exported), `rows.ts` (`ABORT` exported).
- `runner.test.ts`: besides the two named cases, "has a round every 10 minutes until 2 minutes before the window" changed.
  The run no longer ends there but sleeps until the window, which then does not open (`notice_missing`). One case got
  a stricter check of `at`.
- Both new test files run on `scratchMulti()` as a whole, not partly on `multi`: a run holds `erp:online:meta` of its
  platform database, and a test of `pnpm db:online` beside it on `multi` would refuse the window.
- A run that finds the tenant read-only repeats the checks before it goes on, and gives up on a refusal. The brief says
  "from its lock on".
- With a lost platform connection in the window the same run connects again; before the window it ends as before.
- "Tried again until it works" is read as the giving up. The window itself is tried again by the next run.
- `stats.hooks` also holds `waiting`, so that a run killed after the marks does not forget a hook. Such a move still has
  something to do although both marks are set.
- New codes: `rebuild_missing`, `rebuild_failed`, `hook_missing`, `copy_too_old`, `connection_lost`, `stopped`,
  `interrupted`, `database_not_active`, `database_in_use`. New step: `next: 'finish'`.
- The reasons are in `docs/DECISIONS.md`.

## Findings:

- **First full verify: exit 1 after 1737 s.** 73,011 tests passed and one failed:
  `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no
  procedure that removes a policy": `expected [ 'pubd9b047766a04' ] to deeply equal []`. It reads all plans of the shared
  `test` database before and after a save; the likely cause is a plan of another file that existed only in between. It
  uses nothing of the copy. Alone it passed (9 of 9), and the second full run was green.
- For TS6DS08b: after giving up the move is `ready` and its window still due, so a watch that ignores `at` (one minute
  later) would make the tenant read-only again at once.
- For TS6DS08b: from `switching` on a run tries until it is through or its signal comes, also with `wait: false`. A
  target that stays away holds up a watch for that long.
- For TS6DS08b and TS6DS11c: a move in `switching` whose tenant was sent to another database by hand stops with
  `route_differs` and stays read-only on the source; a person has to look.
- For TS6DS07d: an `abort_requested` before `switching` keeps a window from opening or gives it up, and the move stays
  `ready` with that error. In `scheduled` and `copying` it is still not looked at.
- A server that accepts connections and closes them at once keeps the driver trying by itself, and the run's signal is
  not seen until it answers. A server that refuses connections does not have this effect.

Skipped: none.
