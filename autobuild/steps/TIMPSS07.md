# TIMPSS07 · Settling a load

## Outcome

After a batch each row is known as written, refused with its reason, or still to do, and the links say only what was really written.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.136 and Q40.137; the design C4, C9, C11, 5.4 step 1 and "One end for every run"; reports/TIMPSS01.md (`## Ends of an import`), reports/TIMPSS03.md, TIMPSS06.md
- autobuild/FINDINGS.md, the line TIMPS1-F5; packages/server/src/intake/settle.ts, rows.ts, store.ts; jobs/records-import.ts (`endFailed`, `deleteChunks`); jobs/intake-sweep.ts; packages/records/src/store/written.ts

## Owns

- packages/server/src/intake/settle.ts; packages/server/src/intake/known.ts (new); packages/server/test/intake/settle-load.test.ts (new)

## Do not change

- `settle.test.ts` (TIMPS1's); `isolation/intake-cases/settle.ts`; what `settleRun` means for the sweep and for TIMPS2 (additions only).

## Interfaces

- `errorsOfImport(status, errors)` → `{ code: string | null, rows: Map<line, codes[]> }`. For `status = 'failed'` the **ending entry comes out first**: the one with row 0 or 1, or the last one with `rows_missing` (it carries a row of 2 or more, and may stand after 99 errors of rows). It is the import's code, never a row's error. All others: row minus 2 is the line.
- `settleImport(db, actor, runId, importId, …)` for a **running** load (`settleBatch` is a private name there already), one commit, leaves `batch_import_id`: a command id `writtenBy` knows → `written` with `action`, `written_version`, the row's `result`, the link; a row error → `refused`, the row `skipped` with the first code, all codes in `issues`; anything else → back to `open` with the command id it has.
- **C9's rule, word for word**: a batch that ended `done` and settled nothing closes its open rows as `refused` **in that same commit**, reason `not_written`. There is no counter and no second round.
- **`settleRun` gets the errors too**: `setRefused` takes reason and issues of each row from its import's errors; only a row nobody named is `not_reached`.
- **`known.ts`**: `loadMark(tx, projectId)` → `{ options, collectRunId }`: the options that change a cell (default country, currency, zone) and the newest collect run. A load keeps it in its cursor, prepares every row with these options, not the project's of now, and takes the run's own plan.
  `knownOf(run)` gives hash and owner from staging **only if** the run has a mark and `collectRunId` is still the newest; else `contentHash: null`, which makes the next import write. Never a hash from today's plan or options.
- **The hash and pass 2**: a row whose pass 2 is still to come, was dropped or was refused has a link with hash null; the row's last pass that is written sets it.
- The owner is cut or dropped above 254 characters here, so that one long value never fails 1,000 rows.
- `changed_during`: the version written is not the link's plus 1. Counted as an issue. `record_version` moves only by the next step.
- **TIMPS1-F5.** `settleRun` waits not only for a `cancelled` import, but for each end after which a slice may still write (S01: expired, restored). An import that failed by itself does not wait. Tested with the real job at work while the sweep or the restore hook ends the import.
- `settleEarlier(db, actor, projectId)` → `'none' | 'settled' | 'wait'`: `settleRun` for every ended run with `open` or `handed` rows, then `ledgerOf` for rows of an import still at work. `wait` as long as `settleRun` says `done: false` or such rows are left. Preview and load both call it.

## Done when

- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts` passes. New: 250 refused rows in one batch, each with its own reason; written, refused and open in one import; `done` with nothing written ends after one round; `rows_missing`; `restored` after 99 errors; a stalled run with three named errors;
  the plan or an option changed after a load gives hash null; a new collect does too; pass 2 refused; `changed_during`; a link to another record stays; an owner of 300 characters; F5; two settlers at once; `settleEarlier` with an import at work
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS07` passes; the report has `F5:`
- Reviewer's faults, each red: `rows_missing` taken for a line; the wait for `expired` removed; `open` turned to `refused` in a running load; the version moved by more than one; the hash set although pass 2 was refused; `knownOf` with the project's plan. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step. The turn (S08); undo; the mark (S07a).
