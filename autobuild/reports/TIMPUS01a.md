STATUS: DONE

# TIMPUS01a · The tables of the documents

Built: migration `4050` with `tenant.intake_documents` and `tenant.intake_document_parts` (both protected, `transient`) and
`intake_sources.read_as`; `packages/server/src/intake/document-store.ts`, which alone reads and writes the two tables; their
deletion with the source, the project, the staging, an erasure and a restore.

## Done when

All counts are from the last run of each command, on the code as it is now, except where the line says otherwise.

| Item | Command | Result |
| --- | --- | --- |
| Store and sweep | `timpu-gate.mjs tests packages/server/test/intake/document-store.test.ts packages/server/test/intake/sweep.test.ts` | 2 files, 55 tests passed; `ok` |
| Tables and rights | `timpu-gate.mjs tests packages/db/test/tenant-tables.test.ts packages/db/test/intake-tables.test.ts packages/db/test/contract/client-role.test.ts` | 3 files, 108 tests passed; `ok` |
| Restore, deletion, export | `timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/server/test/export/export-secrets.test.ts` | 3 files, 63 tests passed; `ok` |
| Isolation | `timpu-gate.mjs tests packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures.test.ts` | 2 files, 618 tests passed; `ok` |
| Fences | `timpu-gate.mjs outside`, `fences`, `phases` | each `ok`, exit 0 |

Where each proof stands:
- No row left after a restore, and `read_as` still there: `expectStopped` in `restore/intake.test.ts`, through the staff job and through `pnpm tenant:restore`; another tenant's rows are unchanged.
- After `markStagingStale`: `sweep.test.ts`, before any sweep runs.
- After a tenant deletion: `export-delete.test.ts` counts every tenant table; both new ones had rows before it and are not in the archive.

Also run, once: `uploads`, `collect`, `collect-job`, `no-values`, `stage`, `isolation/jobs` and `packages/db/test/contract`: 13 files, 1,788 tests passed.

The whole `pnpm verify` was started with `timpu-gate.mjs start TIMPUS01a` as the last command on code or database. Its result is not known here; it stands in `.tmp/timpu-verify-TIMPUS01a.*`.

## Tables for the next steps

Reuse: what TIMPUS01b to TIMPUS09 need and what exists (read by name, not tried out)

| Needed | Exists | File |
| --- | --- | --- |
| The feature, off | `intake.documents` | `packages/config/src/feature-keys.ts`, `features.ts` |
| A page limit | `INTAKE_LIMITS`, `intakeLimitsOf`; no `documentPages` in it yet (TIMPUS01b) | `packages/config/src/intake-limits.ts` |
| A setting of what may leave | `intakeSettings`, `mayLeave(sends, 'document')`; no `documentSends` yet (TIMPUS01b) | `packages/server/src/intake/settings.ts` |
| Adding a file or a text the server holds | `addSource`, `SOURCE_TYPES`, `MAX_SOURCES` (20) | `packages/server/src/intake/uploads.ts` |
| Clean names, extensions | `cleanFileName`, `extensionOf` | `packages/server/src/files/detect.ts` |
| The place of a reader in the collect | `SourceType.reader: 'documents'`, `registerReader`, `sourceStaged`, `scanSource`, `commitInSlice` | `packages/server/src/intake/collect.ts` |
| Writing staged tables with places | `beginObject`, `stagePage`, `endObject`; `intake_rows.places` | `packages/server/src/intake/stage.ts`, migration `4002` |
| Runs | `startIntakeRun`, `moveRun`, `saveProgress`, `cancelRun`, `RUN_JOBS`; kind `extract` is allowed by `4000` | `packages/server/src/intake/store.ts` |
| A job on a run | `workOnRun`, `accountNow`, `noteDropped` | `packages/server/src/jobs/intake-run.ts` |
| The task | `intake.extract` | `packages/server/src/ai/tasks.ts` |
| Estimate, pieces, state, going on | `estimateReading`, `planPieces`, `startState`, `raiseBudget`, `readPieces`, `intakeExtractHooks` | `packages/server/src/intake/documents/` |
| Marked text | `visibleLines`, `hiddenText`, `countLeftOut`, `refuseMarked` | `packages/server/src/intake/documents/visible.ts` |
| May the model be asked | `textModelReady`, `stageRefusal`, `quotaRefusal`, `countDaily` | `adapters/model.ts`, `middleware/stage.ts`, `limits/quota.ts`, `ai-limit.ts` |
| Size of a picture from its first bytes | `readHeader` | `packages/server/src/images/header.ts` |
| Reading a document (in tests only) | `readDocument`, `processRunner` | `packages/intake-docs/src/read.ts`, `src/process/runner.ts` |
| The rows of a document | `partsOf`, `addPart`, `beginDocument`, `saveDocument`, `saveDocumentState`, `confirmDocument`, `emptyLines`, `deleteDocuments`, `documentOf`, `documentWithParts` | `packages/server/src/intake/document-store.ts` (this step) |

No package was searched for: tables, isolation and restore are this platform's own (builder rule 14).

Fits: design 10.3, line by line

| Of | Assumption | In the code |
| --- | --- | --- |
| TIMPS1 | kind `intake_source`, scanned by `intake.collect` | as designed |
| TIMPS1 | the extension list | as designed (`SOURCE_TYPES`), without any document type yet; `.txt` goes to the tables reader |
| TIMPS1 | `intake_sources`, `_objects`, `_rows`, `_runs`; one active run a project; the sweep | as designed; the one run is held by the index `intake_runs_active_idx` |
| TIMPS1 | a function that adds a source from bytes, counted in the 20 | as designed: `addSource` |
| TIMPS | `preview.get` gives rows by `rowNo` | TIMPS is not in the tree: there is no `preview.get`. `tables.get` (`getTable`) gives the first rows in the order of `row_no`, without the number |
| TIMPA | the evaluation takes a further task; `intake.ai` exists | as designed: `packages/server/test/ai-eval/cases/intake-extract`, both keys named in `extract.ts` |
| TIMPR | nothing | nothing |

Measured: `ERP_SLOW_TESTS=1 pnpm exec vitest run packages/server/test/intake/document-store.slow.test.ts` (new), 5,000,000 characters on 500,000 lines, one run:

| Answer of the reader | In one row | In parts of 100,000 lines, each commit | Read whole | Deleted |
| --- | --- | --- | --- | --- |
| a text | 1,204 ms | 217 to 305 ms | 343 ms | 10 ms |
| with a box for each line | 3,761 ms | 754 to 1,408 ms | 1,248 ms | 21 ms |

A text alone would stay under the 2 s of the brief. Lines with boxes do not, so `partsOf` splits at 100,000 lines.

## What later steps should know

- `resume` null with `position` null means read to the end; `beginDocument` therefore sets `position` to `{ part: 1, table: 0, row: 0 }`.
- Writers answer `NotFoundError` when the document is gone (an erasure or a restore between two slices). `saveDocumentState` answers null when another state came first: the caller must then undo its whole commit.
- NUL and half surrogate pairs are stored as U+FFFD, one character for one, so places keep counting. TIMPUS03a compares heads of tables with the stored ones: a name with such a character would differ from the reader's.
- `continues` of a found table is not stored: the same `number` stands in a later part again.

Export: `export-secrets.test.ts` leaves `TRANSIENT_TABLES` out of the comparison, so the two tables get **no** line in `export-columns.ts`; the only line changed is `intake_sources` in `TENANT_COLUMNS`, which gained `read_as`. `EXPORT_RULE` stays, since nothing was taken out.

Deviations:
- An index `(tenant_id, project_id)` on `intake_document_parts` too; the brief names it for the other table only. The sweep asks by project.
- The database checks of `resume` and `state` stand at 24,576 and 384,000 bytes; the limits of the brief (16 kB, 256,000 bytes) are kept by `document-store.ts` on the JSON. A `jsonb` prints longer than its JSON, so a check at the limit would refuse a valid state.
- Checks the brief does not name: `format`, `sha256`, the three confirmation columns together, the shape of each JSON column.
- Outside "Owns": `packages/server/test/isolation/intake.test.ts` (the new rows are named in the cases of the world) and the new `document-store.slow.test.ts`.
- Three test titles changed with their content (`tenant-tables`, `isolation/intake`, `sweep`). `tools/test/count-baseline.json` still has the old ones: no check of this step asked for it, and I did not run `count.mjs --compare`.
- `docs/DECISIONS.md` has four lines: the index, the two limits, the size of a part, and that no write makes a deleted document again.

Skipped: nothing.

Deploy: a merge brings the additive migration `4050` (two empty tables, one nullable column). No online step. Nothing fills the tables yet.

Not verified:
- `markStagingStale` has no caller in production code; only tests call it. Finding `TIMPU1a-1` in `autobuild/FINDINGS.md`: who builds the erasure of a person.
- The times on a hosted database. The local PostgreSQL runs with `fsync=off` and without a network between.
- The result of the whole `pnpm verify` (above).
