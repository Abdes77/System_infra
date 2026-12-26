# TIMPS1S09b · What a write became, and one end for every run

## Outcome

However a run ends, the ledger afterwards says for each row whether it was written, as what version, and the links
know every record that was written. Without this a second import would create such records again. (Needs neither
package.)

## Read

- **autobuild/CORRECTIONS.md line 10**; autobuild/SPEC.md Q40.116; docs/design/part-40-core.md C3, C9, C11, section 3
  (`intake_links`, `intake_writes`), 5.4 steps 1 and "One end for every run", section 10 (TIMPCP)
- packages/records/src/store/history.ts (`commandIdOf`, the read of versions in both record layouts),
  packages/records/src/index.ts lines 75 to 95, packages/records/test/history/command-id.test.ts
- packages/server/src/jobs/records-import.ts (what `errors` of `tenant.imports` holds; `status`)

## Owns

- packages/records/src/store/written.ts, packages/records/src/index.ts (one export line), packages/records/test/written.test.ts
- packages/server/src/intake/{settle,store}.ts, packages/server/test/intake/settle.test.ts
- packages/server/test/isolation/intake-cases/settle.ts (new) and isolation/intake.test.ts (mount it)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/records/src/**` but the two files above (T12D changes history.ts); the other files of `packages/server/test/isolation/intake-cases/`.

## Interfaces

- **From the review of TIMPS1S09a** (read note 2 of `autobuild/reports/TIMPS1S09a.review.md`): a cancelled import may still write. The
  cancel sets `cancelled` at once, while `records.import` looks at the status only at the start of a slice and at its closing
  commit. A settle in between would take rows for `refused` that are written a moment later. So "neither `queued` nor
  `running`" is not proof enough for a cancelled import: settle its rows only when no slice of it can still be writing (longer
  than a slice's time limit since the import's last change), or let a later call correct a `refused` row that `writtenBy`
  finds written. Choose what is simplest and right, write the choice as `- TIMPS1S09b:`, and test exactly this race.
  `jobs/records-import.ts` and `procedures/csv.ts` stay as they are.

**`writtenBy(db, typeId, writes: { recordId: string; commandId: string }[]): Promise<Map<string, { version: number;
action: 'create' | 'update' }>>`** in `@erp/records`: from `tenant.record_versions` by the key (type, record), so by index,
in both record layouts and log layouts as `commandIdOf` reads; at most 1,000 writes a call. A command id found on
another record or type is **not** in the answer. Never `tenant.command_log`: it is emptied after 14 days and a
restore keeps it while records are rewound. A `remove` action is left out.

**`intake/settle.ts`**:

- `ledgerOf(db, runId, …)`: a run's ledger rows by `seq`, in pages.
- `settleRun(db, actor, runId, { clock?, sliceMs? }): Promise<{ done: boolean; written: number; refused: number }>`: for every
  `open` and `handed` row, 1,000 at a time, one `commitChange` a batch (action `intake.run.settle`, event
  `intake.run.changed`), as many batches as a slice of `SLICE_MS` holds; `done: false` means call again.
  - Which rows: with an `import_id`, once that import is neither `queued` nor `running`, or is gone. Without one (passes
    3 and 4, runs of kind `people` and `files`), once the run itself is not active. Others are left as they are.
  - **Which staged row**: `object_no` and `row_no` alone do not prove it, since a new collect puts other rows in the same places. A staged row is
    read or written only when its object's `object_key` equals the ledger's `source_object` and its `source_key` equals the ledger's
    `source_key`; otherwise staging "no longer knows" it, and what would come from it is null.
  - Written: `state` `written`, `action`, `version`; that staged row's `result`. The link is inserted, or
    updated: pass 1 with `record_version`, `run_id`, and hash and owner **when staging still knows them, else null**.
    For every pass an existing link's `record_version` moves only when the version written is the next one after it, so a
    change a person made in between still shows.
  - Not written: `refused` with reason `not_reached` (`skipped` on the staged row), the link untouched.
  - Rows are locked and compared by state, so a second call, or two at once, change nothing twice.
- It asks nothing of a person's rights and answers nobody: numbers only. It works after `command_log` was emptied and
  after staging was cleaned.
- `afterWritten`: the one place where a row is settled as `written` is a named function in the same transaction, since
  TIMPCP adds a call there.

Where `content_hash` comes from: the design defines it over the handed cells, which TIMPS computes. This track has no
`prepareRow`: leave the hash null (null forces a write) unless a caller hands a function that gives it. Say so in
docs/DECISIONS.md as `- TIMPS1S09b:`.

Until TIMPS exists the tests write ledger rows and imports as plain SQL and the records through the store with
`commandId`, also with `writeCommandRow` where the import's own path matters.

**Isolation**: `intake-cases/settle.ts`, `TIMPS1 case 8: …`: a person used a ledger row's command id on another record, on
another type, before the hand-over and after its log row was emptied: settling does not take the row for written.
Write it before the function.

**Rule 14.** Built on the record history; no marker, no second log.

## Done when

- `pnpm test packages/records/test/written.test.ts packages/server/test/intake/settle.test.ts` passes: created, updated,
  refused, mixed; log emptied; staging gone; open ledger rows, then a new collect with the rows in another order, then settling (no foreign
  hash, owner or `result`); an active import left alone; a gone import; pass 2, 3, 4; link version one
  behind, equal and two behind; cut off between batches; twice and twice at once; 5,000 rows in slices
- `node autobuild/steps/timps1-gate.mjs cases 8` exits 0
- `pnpm test packages/records/test/history packages/records/test/commands` passes unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The load's own turn, reasons from `imports.errors`, `changed_during` (TIMPS); who calls it: S10a's sweep.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S09b.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S09b` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S09b` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
