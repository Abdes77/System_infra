STATUS: DONE

# TIMPS1S09b · What a write became, and one end for every run

Verify: exit 0 in 1399 s
Added to verify: 7.1 s

## Done when

1. `pnpm test packages/records/test/written.test.ts packages/server/test/intake/settle.test.ts`: `Test Files 2 passed (2)`, `Tests 42 passed (42)`.
   - `written.test.ts` (18): both record layouts and both kinds of storage; create, update, removal, another record, type and workspace; log
     emptied; an id used twice on one record; malformed ids; over 1,000 writes; `explain` on 20,000 more rows: `record_versions_pkey` by `record_id`, no `Seq Scan`.
   - `settle.test.ts` (24), by the brief's list:
     created, updated, refused and mixed in one run, with the log emptied; staging gone; open rows and then a new collect (rows in another
     order, without keys, another table in the place, a `stale` table); an active import left alone; a gone import; pass 2, 3 and 4; link one
     behind, equal, two behind and ahead; cut off between commits; twice and twice at once; 5,000 rows in slices.
   - The race the brief names runs the real job: after the first row of a slice the import is cancelled through `records.importCancel` and the
     run settled at once; the slice goes on and writes a second record. Nothing is settled until the wait is over; then both rows are `written`.
2. `node autobuild/steps/timps1-gate.mjs cases 8`: `timps1-gate cases: ok`, exit 0. `intake-cases/settle.ts` was written first and failed for want of
   the module. It is mounted in `isolation/intake.test.ts`.
3. `pnpm test packages/records/test/history packages/records/test/commands`: `Test Files 4 passed (4)`, `Tests 58 passed (58)`; no file there changed.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. The whole `pnpm verify`, after the last change of code: exit 0, `Tests 57905 passed | 48 skipped (57953)`. An earlier full run was cut off by a
   restart of the container and has no result; it is not counted. `timps1-gate added`, `verify` and `fences`: ok.

Four rules were broken for a moment, each put back afterwards. Failing tests: no wait for a cancelled import, 2; staged row by its place only, 3;
the link's version always moves, 1; `writtenBy` without the record id, 2 of case 8.

## Built

- `writtenBy(db, typeId, writes)` and `WRITTEN_BY_MAX` in `packages/records/src/store/written.ts`, one export line.
- `packages/server/src/intake/settle.ts`: `ledgerOf`, `settleRun`, `afterWritten` (the one place a row becomes `written`; TIMPCP adds its call there),
  `CANCELLED_WRITES_MS`. A commit of 1,000 rows without staging took 73 to 96 ms in one local measurement.
- Six `- TIMPS1S09b:` lines in docs/DECISIONS.md.

Rule 14: platform-specific, so nothing was searched or copied; built on the record history. Rule 16: no screen was left out.

## For the reviewer

- **The choice for a cancelled import**: its rows wait until 30 s after the cancel (the runner's 20 s limit and 10 s for the row being written).
  Correcting `refused` rows later was not chosen, since the sweep finds runs by `open` and `handed` rows and would never come back to them.
- 30 s is reasoned from the runner's limit, not proven: a process that stood still for longer and then went on could still write one row.
- An import that T06C's sweep ends as `expired` after 7 days is `failed`, not `cancelled`, so it does not wait. A slice at work in that very moment
  has the same race. I left it, as the brief speaks of the cancel only.
- A write to the ledger row's own record with the ledger row's own command id counts as the import's, whoever made it. The history cannot tell
  them apart, and the import job takes such a row for written too. No procedure answers a command id of the ledger.
- Two calls at once: the slower one may write an audit entry with 0 and 0. It changes no row.

## For later steps

- **TIMPS (preview), S10a (sweep)**: `done: false` with 0 written and 0 refused means the rows wait for a cancelled import: come back with `afterSeconds`
  of some seconds, do not loop. `done: true` can leave rows of an import that is still active: the preview must look with `ledgerOf` for `open` and
  `handed` rows before it takes a row for new, else it creates such records twice.
- **TIMPS (preview)**: a refused row leaves `result` `skipped` and `reason` `not_reached` on its staged row. The first slice of a preview must clear
  `result` too, else the row is never loaded.
- **TIMPS (load)**: `settleRun` also refuses `open` rows whose import is over, as the brief says, so a load calls it only when it ends. Hash and owner come
  through the option `knownOf`.
- **TIMPS1S06c, TIMPVW**: when a page replaces a staged row under the same key, its `source_key` has to become null until the next preview, else
  a late settling could take the hash of the new cells for the old write.

Deviations:

- `settleRun` has one more option, `knownOf`, for hash and owner (the brief's "unless a caller hands a function"). The owner too needs the plan, so it
  comes the same way and is null until then.
- A staged row counts only in a table that is `ready`, besides the two keys the brief names (a restore leaves `stale` tables of a later time).
- Only pass 1 inserts a link and sets a staged row's `result`; a link to another record, or of a later version, stays as it is.
- `intake-cases/settle.ts` imports `settleRun`, although the folder's rule is to import nothing of `src/intake`: no procedure settles.
- `packages/server/test/intake/mark-support.ts`, not named under "Owns", got two optional members in a type. `UUID` of `intake/store.ts` is exported now.

Skipped: none.
