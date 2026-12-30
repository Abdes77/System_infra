# TIMPSS07 · Settling a load

## Outcome

After a batch each row is known as written, refused with its reason, or still to do, and the links say only what was really written.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.136 and Q40.137; the design C4, C9, C11, 5.4 step 1 and "One end for every run"; reports/TIMPSS01.md (`## Ends of an import`), reports/TIMPSS03.md, TIMPSS06.md, TIMPSS07a.md
- autobuild/FINDINGS.md, the line TIMPS1-F5; packages/server/src/intake/settle.ts, rows.ts, store.ts; jobs/records-import.ts (`endFailed`, `deleteChunks`); jobs/intake-sweep.ts; packages/records/src/store/written.ts

## Owns

- packages/server/src/intake/settle.ts; packages/server/src/intake/known.ts (new); packages/server/test/intake/settle-load.test.ts (new)

## Do not change

- `settle.test.ts` (TIMPS1's); `isolation/intake-cases/settle.ts`; what `settleRun` means for the sweep and for TIMPS2 (additions only).

## Interfaces

- `errorsOfImport(status, errors)` → `{ code: string | null, rows: Map<line, codes[]> }`. For `status = 'failed'` the **ending entry comes out first**: the one with row 0 or 1, or the last one with `rows_missing` (it carries a row of 2 or more, and may stand after 99 errors of rows). It is the import's code, never a row's error. All others: row minus 2 is the line.
  An `expired` import with 100 entries has **no ending entry: `code: null`**, and no row's error is taken for it. `restored` may be entry 101. The list holds entries, not rows: collect every code of a row, and 100 entries may name fewer rows.
- `settleImport(db, actor, runId, importId, …)` for a **running** load (`settleBatch` is a private name there already), one commit, leaves `batch_import_id`: a command id `writtenBy` knows → `written` with `action`, `written_version`, the row's `result`, the link; a row error → `refused`, the row `skipped` with the first code, all codes in `issues`; anything else → back to `open` with the command id it has.
  **The history is asked before the errors**: a row named `id_taken` whose command id the history knows is `written` (the command log had forgotten it). One the history does not know is `refused` as `id_taken`, without a link, and is not handed over again; the next preview gives the row a new id.
- **Only the import's own write counts.** `writtenBy` does not look at the user: a colleague's write made with the command id of a row that was never written would be linked as the import's, here and in `settleRun`. Take a version for the import's by the same rule as the mark does since S07a (`intake/mark.ts`: first of its record by the project's owner with that command id, version 1 for a row of a `create` batch); one rule, not a copy of it. Tested for a running load and for `settleRun`; the reviewer plants the fault. If a protected case says otherwise, the case holds: report it.
- **C9's rule, word for word**: a batch that ended `done` and settled nothing closes its open rows as `refused` **in that same commit**, reason `not_written`. There is no counter and no second round.
- **`settleRun` gets the errors too**: `setRefused` takes reason and issues of each row from its import's errors; only a row nobody named is `not_reached`.
- **`known.ts`**: `loadMark(tx, projectId)` → `{ options, collectRunId }`: the options that change a cell (default country, currency, zone) and the newest collect run. A load keeps it in its cursor, prepares every row with these options, not the project's of now, and takes the run's own plan.
  `knownOf(run)` gives hash and owner from staging **only if** the run has a mark and `collectRunId` is still the newest; else `contentHash: null`, which makes the next import write. Never a hash from today's plan or options. The hash is `contentHash` of the row prepared as a create, for an update too (S03), never of the cells handed over.
- **The hash and pass 2**: a row whose pass 2 is still to come, was dropped or was refused has a link with hash null; the row's last pass that is written sets it.
- The owner is cut or dropped above 254 characters here, so that one long value never fails 1,000 rows.
- `changed_during`: the version written is not the link's plus 1. Counted as an issue. `record_version` moves only by the next step.
- **TIMPS1-F5.** `settleRun` waits not only for a `cancelled` import, but for each `failed` one whose code is not one the job itself writes (`no_access`, `not_found`, `forbidden`, `rows_missing`, the header codes `duplicate_column` and `unknown_column`): so for `expired`, `restored` and `null`. An import that failed by itself does not wait. Tested with the real job at work while the sweep or the restore hook ends the import.
- **What F5 cannot close.** A restore to a moment before the hand-over takes the import **and its ledger rows** away. A slice at work may write the rest of its rows after it: at most one batch, for at most the runner's limit. These records have no link and are not quiet, nothing can settle them, and the next import creates them once more.
  Tested with the real job (import, chunks and ledger rows removed in the middle of a slice): the job ends without an error, `settleRun` and `settleEarlier` do not wait for ever, no link is made. Say the limit as it is under `F5:`; S13a writes it into FINDINGS.
- `settleEarlier(db, actor, projectId)` → `'none' | 'settled' | 'wait'`: `settleRun` for every ended run with `open` or `handed` rows, then `ledgerOf` for rows of an import still at work. `wait` as long as `settleRun` says `done: false` or such rows are left. Preview and load both call it.

## Done when

- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts` passes. New: 250 refused rows in one batch, each with its own reason; written, refused and open in one import; `done` with nothing written ends after one round; `rows_missing`; `restored` after 99 errors and as entry 101; `expired` behind 100 entries (`code: null`, and the wait); `id_taken` known and unknown to the history; a stalled run with three named errors;
  a created and an updated row with the same source cells get the same hash; the plan or an option changed after a load gives hash null; a new collect does too; pass 2 refused; `changed_during`; a link to another record stays; an owner of 300 characters; F5; an import gone with its ledger rows; two settlers at once; `settleEarlier` with an import at work
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS07` passes; the report has `F5:`
- Reviewer's faults, each red: `rows_missing` taken for a line; the wait for `expired` removed, or only for a null code; the errors read before the history; `open` turned to `refused` in a running load; the version moved by more than one; the hash set although pass 2 was refused; the hash over the cells handed over; `knownOf` with the project's plan. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step. The turn (S08); undo; the mark (S07a).
