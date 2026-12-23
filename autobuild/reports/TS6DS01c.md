STATUS: DONE

# TS6DS01c · Generated tables move with their tenant; a type that is being moved refuses the move

Verify: exit 0
Verify time: 1689 s

(One full run after the last change: `Test Files 1815 passed | 27 skipped (1842)`, `Tests 72755 passed | 50
skipped (72805)`; `verify: pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `pnpm test ok`. This step adds no
skip.)

## Done when

- **`pnpm test packages/db/test/copy packages/db/test/generated` passes, no case over 5 s.** Run together with
  `write-path/exports.test.ts` and `test/migrate`: `Test Files 28 passed (28)`, `Tests 477 passed (477)`. In the
  verify run: `test/copy` 10 files, 227 tests, slowest 1.7 s; `test/generated` 8 files, 167 tests, slowest 1.4 s.
  `packages/db/test/copy/generated.test.ts` (18 cases) has two scratch databases of its own. By item:
  - *A placed type* (placement `moved`, three rows, a column and an index added later): the replay stopped after
    `create_1` goes on with `columns_2` and `index_3`, a third one applies nothing, and ledger and table shape are
    equal on both sides. Then the bulk copy, a change, a deletion and a new row through the change log, a round
    (`recordIds: 3`), `verifyAndRepair` with `ok: true, rounds: 0, differing: []`; the source keeps its three rows.
    The preflight: nothing at the first run, `columns_differ` when resuming, for the table and for the column.
  - *Another tenant's table* in the source, in the target and in both: no refusal, and no statement of the copy,
    the round, the verification or `measureTenant` names one (every statement is recorded); their rows are as
    before. A planted row of the moving tenant in each: `policy_missing`, at the first run and when resuming.
  - *States*: placement `copying`, `switching`, `reverting` and column `filling`: `type_move_running`. The eight
    other placement states pass and are equal on both sides after the bulk copy, `rev` 11 to 18 included; so are
    column rows `requested`, `added`, `live`.
  - *A forged ledger row* (`checksum_mismatch`), *`STANDBY_URLS`* (`standby_configured`), a target that does not
    answer and a URL that is none: `generated_failed`, no table and no ledger row in the target, no URL in the
    error (its whole `util.inspect`, hidden members included).
  - *The hourly phase*: `apply.test.ts`: a move that starts while the phase waits for the lock, after it read its
    rows: both items wait with one line and `ddl_pending` stays, the other tenant's item is done in the same run,
    and the items run after the move is closed. `parity.test.ts`: the same for parity.
- **typecheck, lint and check**: part of the green verify above.
- `ps -ef | grep -c "[v]itest"` prints 0; no scratch database (`erp_ts6d_*`, `erp_t10a_*`) is left.

## What was built

- `copy/policies.ts`: `policyOf`, `isGenerated`, `tenantTables` (the catalog without the generated tables of
  others, by the ledger of that database). `bulk.ts`, `plan.ts`, `preflight.ts` and `catchup.ts` use them.
- `copy/generated.ts`: `replayGenerated({ from, to, tenantId, log, env })` and `GeneratedFailedError`, which has
  the members of a `Refusal`: `code: 'generated_failed'`, `detail: [<code of the cause>]`. The cause itself is not
  attached, because it may hold a URL.
- `copy/preflight.ts`: `type_move_running`, the rows in tables of others, the rule for the first run and a resume.
- `generated/apply.ts`: the skip, for items and parity.

## Findings

- A gap the brief does not name, closed in the same check of `apply.ts`: the phase reads its rows before it waits
  for the lock. A tenant whose move ended meanwhile would have got its table in the old database, with
  `ddl_pending` cleared, and its placement in the new one would have waited for ever. The check also reads
  `platform.tenants.database_id`; `apply.test.ts` covers it.
- `replayGeneratedMigrations` waits at most 60 s for a lock. While the hourly phase builds a large index the
  replay can end with `generated_failed` and detail `lock_busy`. Nothing has run then and a later call goes on, so
  TS6DS07a should treat that detail as "try again", not as a reason to end the move.
- The preflight reads the running type moves once. That a type starts to move later is for TS6DS07b, whose brief
  has that check.

## Deviations

- "Nothing is opened" without a ledger row: one short connection to the source is needed to see that. The target
  is not opened and no lock is taken (tested with a target URL that leads nowhere).
- "Something to replay" beside a standby means a ledger name the target lacks, so a resumed move with its tables
  in place goes on.
- `type_move_running` names the table in its detail, not the state or the type: a refusal never holds a value of a
  row.
- Files changed outside "Owns", each to wire this in: `copy/catchup.ts` (the import of `policyOf`);
  `move-guard.ts` (`platformRunner` also takes a transaction, a type only); `test/generated/support.ts` (the
  platform row goes to the given `env`; `movedMove`); `test/write-path/exports.test.ts` (the pinned list of files
  that run statements on a connection of their own gets `copy/generated.ts`).
- Four lines in `docs/DECISIONS.md`.
- Rule 14: no search, the step is platform-specific; it wraps the replay that exists.

## Skipped

None.
