# TIMPUS01a · The tables of the documents

## Outcome

The two tables of the documents exist with everything a tenant table needs here: isolation, export, restore, erasure, clean-up,
deletion. A source remembers that it was pasted to be read as a document.

## Read

- autobuild/steps/TIMPU-common.md; **autobuild/CORRECTIONS.md** (all); autobuild/SPEC.md Q40.470; docs/design/part-40-documents.md sections 3 and 10.3
- docs/HOWTO.md: "Add a migration", "Add a tenant table"; packages/db/migrations/tenant/4001_intake_sources.sql, 4002
- packages/db/src/tenant-tables.ts (the `intake_*` lines); packages/server-admin/src/restore/intake.ts (`stopIntake`)
- packages/server/src/intake/store.ts: `ORDER`, `SweptTable`, `deleteRows`, `markStagingStale`; `removeSource`, `discard` in uploads.ts; `failSource` in collect.ts
- packages/server/src/intake/documents/types.ts (`ExtractState`, `ReadInput`); packages/intake-docs/src/{types,limits}.ts

## Owns

- packages/db/migrations/tenant/4050_intake_documents.sql; packages/db/src/{tenant-tables,schema/tenant}.ts;
  packages/db/test/{tenant-rows,tenant-tables.test,intake-tables.test}.ts, packages/db/test/client-role.extras.json (a line for each new table)
- packages/server/src/intake/document-store.ts (new), `store.ts`, `uploads.ts`, `collect.ts` (the functions named above), packages/server/src/jobs/intake-sweep.ts
- packages/server-admin/src/{restore/intake.ts,lifecycle/export-columns.ts}, packages/server-admin/test/{restore/intake,export-delete/export-delete}.test.ts
- packages/server/test/intake/{document-store.test.ts (new),sweep.test.ts}; packages/server/test/isolation/world.ts (`seedIntake`), isolation/intake-cases/support.ts (`INTAKE_TABLES`, which `resetIntake` empties)
- docs/ARCHITECTURE.md (the table lists); autobuild/FINDINGS.md

## Do not change

- As TIMPU-common.md says

## Interfaces

**Reuse** (builder rule 14): a table under `Reuse:` in the report, for each thing TIMPUS01b to TIMPUS09 need: the existing code or
package, with its file. Start from CORRECTIONS 8. A second table `Fits:` goes through design 10.3 line by line: as designed, or how the code differs.

**Tables** (CORRECTIONS 7), both `tenant_fn.protect`, restore kind `transient`, no column named `version`, comments `Personal data: …` on what holds text:
- `intake_documents`, key `(tenant_id, source_id)`, index `(tenant_id, project_id)`: `project_id`; `sha256`; `format`; `resume jsonb` (null when read to the
  end; at most 16 kB); `position jsonb` (how far the writing of the last call got: part, table, row; null when all of it is written); `objects jsonb` (`f<number>` for a found table, `t<n>` for an extracted one, to
  `{ objectNo, columns }`; at most 100); `estimate jsonb`; `confirmed_by`, `confirmed_at`, `confirmed jsonb` (token, pages, setting, route, tokens); `state jsonb` (at most 256,000 bytes); `state_no int not null default 0`
  (goes up with every stored state); `outcome jsonb` (unread, unused, hidden, notices: numbers and codes); `created_at`.
- `intake_document_parts`, key `(tenant_id, source_id, part_no)`: `project_id`, `pages`, `lines`, `tables` (number, name, columns, page: no rows), `notices` (code, page, count).
  The largest call of the reader is a text of 5,000,000 characters: write one, measure it against the 5 s of a transaction, and split a call over several `part_no` when it needs more than 2 s (`Measured:`).
  `lines` can be emptied alone; `pages`, `tables` and `notices` stay until the source goes.

**The hint** stands on the source, not in the two tables, because a restore empties those: `4050` adds `read_as text` (null, `text` or `html`, with a check) to `tenant.intake_sources`, which is
restored. Its line in `export-columns.ts` grows by it. TIMPUS02 writes it, TIMPUS03b reads it.

**Deleted** with the source (`removeSource`, `failSource`, `discard`), with the project and the staging (sweep), by `markStagingStale`, and by the restore hook `intake.stop` (CORRECTIONS 12). `export-columns.ts`: do what
`packages/server/test/export/export-secrets.test.ts` asks of a `transient` table, and say in the report which line that is.
`markStagingStale` has no caller in production code: the test calls it itself; say so under `Not verified:` and write the finding (owner: who builds the erasure of a person).

**`document-store.ts`**: read and write of the two tables for later steps (a document with its parts in order, all inside one read).

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-store.test.ts packages/server/test/intake/sweep.test.ts` passes
- `timpu-gate.mjs tests packages/db/test/tenant-tables.test.ts packages/db/test/intake-tables.test.ts packages/db/test/contract/client-role.test.ts` passes
- `timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/server/test/export/export-secrets.test.ts` passes: after a restore, `markStagingStale` and a tenant deletion no row is left; after the restore hook `read_as` is still there
- `timpu-gate.mjs tests packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures.test.ts` passes with the new rows in the world
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Reuse:`, `Fits:`, `Measured:`

## Out of scope

- The limit, the setting, the port (TIMPUS01b); file types, procedures, jobs.
