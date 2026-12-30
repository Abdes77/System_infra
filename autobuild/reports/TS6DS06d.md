STATUS: DONE

# TS6DS06d · The owner tools and a move keep apart

Verify: exit 0
Verify time: 2009 s

(1,821 files, 72,845 tests passed. This was the second full run; the first was red at midnight, see Findings.)

## Done when

- **`tools-lock.test.ts` written first and seen red.** `pnpm test packages/db/test/copy/tools-lock.test.ts` against
  the code before this step: `Tests 28 failed | 2 passed (30)`. The two that passed ask for something that held
  already: `feed:reset -- --all` waits for nothing, and `feed:reset` beside `db:logs switch`. One failing case per
  tool and direction:

  | Tool | Direction | Case | Failure |
  | --- | --- | --- | --- |
  | `db:logs switch` | tool first | in the middle of its write keeps a move out of copying | `expected undefined to match object { name: 'MoveBusyError', code: 'tool_running' }`: `setState` returned and had stored the state |
  | `db:storage revert` | tool first | the same, copying | the same |
  | `feed:reset` | tool first | the same, copying | the same |
  | `db:logs switch` | move first | writes nothing before copying is committed, and refuses then | `the tool wrote beside the move`: `old: 0` instead of `old: 1` |
  | `db:storage revert` | move first | the same, copying | `the tool wrote beside the move`: `storage: 'legacy'` instead of `'split'` |
  | `feed:reset` | move first | the same, read_only | `the tool wrote beside the move`: the epoch raised instead of 1 |

  With the step: 30 of 30 pass, each case under 0.7 s.
  - **The tool first**: six cases (three tools, two states), and two more for `db:logs switch` stopped between two
    batches. The test holds the row the tool writes and sees in `pg_locks` that the tool waits for it.
  - **The move first**: five cases with a commit and five with a rollback; three more for a tool whose limit ends.
  - **Beside each other**: `feed:reset -- --all` with one tenant in `read_only`, one in `copying` and a stand-in on
    `erp:online:meta`; `feed:reset` while `db:logs switch` writes the same tenant; `db:logs switch` holds one tenant
    at a time and none while it waits after the flag.
  - **A lost lock**: the backend is ended during a delete batch, through the command (no further batch, exit 1, run
    again it finishes), and between two copy batches, through the engine's options. Also for the other two tools,
    and for `feed:reset -- --all`, which goes on with the next tenant. No lock of the key is left after a write, a
    refusal or a throw.
- **The test list of the brief** (`packages/db/test/copy`, `write-path`, `migrate/online.test.ts`, the three of
  `tools/db`): `Test Files 23 passed (23)`, `Tests 356 passed (356)`; slowest case 2.3 s.
  `moves-table.test.ts`: no expected value changed. Its case of `withMoveLookup` now calls the function that
  replaced it, and its title names that one.
- **typecheck, lint, check**: part of the green verify above.

## What was built

- `move-guard.ts`: `withToolLocks(env, { refusing, lockMs }, fn)` in place of `withMoveLookup`. It gives `fn` a
  `guarded(tenantId, write)`, which answers `{ refused }` or `{ refused: null, result }`.
- `copy/rows.ts`: `setState(platform, id, from, to, fields?, lockMs = 10_000)`, and `MoveBusyError` with code
  `tool_running`. For TS6DS07a and TS6DS07b: into `copying` and `read_only` it opens a transaction of its own, so
  `platform` must have none open, and should be the reserved connection TS6DS07a plans.
- The update also requires the backend that took the lock. If the driver replaced the connection in between,
  nothing is written and `setState` throws. With that condition taken out, its case in `rows.test.ts` failed.

## Findings

- **First full verify: exit 1 after 2194 s, 1 test failed of 72,895**: `packages/db/test/registry/sealed-path.test.ts`,
  case 5b, `expected [ { action: 'created', … } ] to deeply equal []`, the part `tenant_time.outbox_v2_d20270207`.
  The run began at 23:44 UTC and ended after midnight. The parts had been made on 23 December, and on the 24th the
  owner run rightly made one more day. This step does not touch that code. The second run, wholly on the 24th, was
  green: 2009 s, 72,845 passed. Any verify that runs across midnight UTC can fail there.
- **For the reviewer:** `packages/db/test/write-path/exports.test.ts` pins the files of `packages/db` that open a
  transaction, and `copy/rows.ts` is new in that list. This extends a security list. The file opens the transaction
  on the platform connection it is given and touches `platform.tenant_moves` only. The comment on `move-guard.ts`
  there was brought up to date.
- What is left: a lock lost while a batch is being written is noticed after that batch, as the brief has it. That
  one batch can still commit beside a move that has just begun; the run then fails with exit 1.

## Deviations

- Each try of `setState` for the lock is a short transaction of its own, not one that stays open for up to 10 s.
  Lock, update and commit are in one transaction, as asked.
- The third argument of `commandLogsSwitchOptions`, `onMoving`, gets the tenant id instead of the move: when the
  limit ends no committed move can be named. The line then reads `a move of it is beginning; run this again when the
  move has ended`.
- The three `main` functions take the limit as `io.lockMs`, for tests only; no option or variable was added.
- Changed outside "Owns": `moves-table.test.ts` and `exports.test.ts`, as described above.
- Rule 14: nothing generic was built, so no package search was made.

Skipped: none.
