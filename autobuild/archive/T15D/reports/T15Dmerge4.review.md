STATUS: DONE

# Review of merge a36d9255c (T15D 63e1757ae with main 2e056ed73)

Verdict: approved, with one small repair by the reviewer (not committed). Nothing of main or of the track is lost.

## Findings

1. **Minor, repaired.** `checkWrite` (`packages/records/src/store/rights.ts`) judged an update without values (`{}`) or with values that are no object before the state of the document. The store answers `document_posted` at `id` there (records.md §6.9), the dry run answered `required` or `invalid_type` at `values`. No leak and no wrong write. `refuseFixedRow` now runs first (one line moved); a new test failed before and passes now.
2. **Minor, tests added.** Five things of the merge's own code were held by no test: the order of `setRecordOwner` (state before input); that `setRecordOwner` asks at all (the database guard gives the same answer, so the old case stayed green); the `at: 'post'` filter of `checkNumbers`; a line whose document is cleared where the type does not require one; the state before the faults of the values. Four new cases in `packages/records/test/documents/dry-writes.test.ts`.
3. **Note, no change.** `RETAINED_ON_DELETION` (`packages/server-admin/src/lifecycle/retained.ts`, new from main) is empty "until part 15 adds one". `docs/design/part-15.md` (about line 1267) plans the entry for a later track. Today no procedure posts a document. Before one does, a deletion of a tenant would remove its posted invoices without a kept copy.
4. **Note, no change.** A `null` for a column that is never empty (`service_place`) is shown as `null` by the dry run while the store writes the table's default. Nothing is refused or told wrongly.

`checkWrite` otherwise asks in the order of `create` and `update`, with their paths: system rows, not found, forbidden, state, values, cleared document, org units, entities, document of a new line, number. By design it also refuses a sent value the store would only drop (`read_only_field`, `unknown_field`). A document the caller cannot read gives `document_parent`, at `''` when the field is hidden, whatever its state. What only the written row decides stays with the real write.

## Other code of main and the documents

- Assistant (`ai/actions.ts`): only `checkWrite` and the caller's store. Portal, workflow steps and imports: only the store; the CSV dry run has its own document check.
- Stored totals: they read a typed table through `tableOf` and follow the change log; every system write raises the version. `writeComputed` locks drafts only and then switches rollups off.
- Export and batch purge read the tables from the catalog, so all five new tables are in both. The purge runs as the owner, whom the guards let pass. The slow purge test of all tables is green.
- Restore: `period_locks` is `keep`; `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` are `guard`. The swap holds main's totals rebuild and the track's guard check.
- `tools/api/openapi.mjs`: with `Money` put back in place, every path equals main's but `publicApi/schema`, which gains `autoNumber.at`.
- `packages/server/test/isolation/world.ts` and `whole.ts` are main's, whole.

## Contract files

- `docs/contracts/configuration.md`: every line stands in one of the two parents. The merge line is right.
- `docs/contracts/records.md`: one line is new, the order of refusals in §6.17. It is true of the code, and the record line names it.
- `docs/contracts/tenancy.md`: one line is new, §1.4, which holds exactly the change of each side (the track's tables, main's `totals_*` functions). The merge line is right.

Older lines, now change records: I took the files from git by hash. 349221ad (`docs/contracts/configuration.md`), c9926991 (`docs/contracts/records.md`) and 8243824e (`docs/contracts/tenancy.md`) hold no line that is in neither of their parents. The reason is true: main has merge lines that name b18017f1, 18dbf1bf and 371461f1 as parents. Clause and reason of all six lines are true.

## Tests changed in the merge

None is weaker. The recalc count 11 is the one statement of `switchOffRollupsOf`. The two files added to the `owner_id` list only insert or declare it. The counts (65 keep, 63 without the feed, seven guard, five transient) are the sums of both sides.

## countPostedDocuments (added on the coordinator's request, written by the author)

I read `.tmp/count-posted.py` and ran it once after the verify. It adds the function to `packages/records/src/store/document-state.ts`, exports it from `@erp/records` and adds two tests to `packages/records/test/documents/registry.test.ts`. Judged right:

- it asks every table of the registry with `document`, by tenant alone, so a tenant's own type on the table counts;
- `draft` does not count, `posted` and `reversed` do, a deleted mark is not asked;
- another tenant's documents never count, on the client and on the admin role (row security and a filter of its own);
- staff packages reach it with `getTenantDb(id, 'admin').read(countPostedDocuments)`, with no join of schemas.

I added one test: the statement names every document table of the registry. Nothing calls the function yet; the automatic deletion job must still be made to ask it.

## Planted faults

Each alone; the file was restored from a copy and its checksum compared after the run. The copy of `rights.ts` holds the repair, that of `document-state.ts` the new function.

| Fault | Went red |
| --- | --- |
| no `refuseFixedRow` | 3 cases of dry-writes |
| no `step.refuseFixed` in `setRecordOwner` | new case only (rights, state, input) |
| `setRecordOwner`: state after the input | new case only |
| path `id` instead of the first field sent | 2 cases |
| `checkNumbers` without the `at: 'post'` filter | new case only |
| target document of a moved line not asked | 2 cases |
| no `refuseSystemRows` in `checkWrite` | 1 case |
| no document check on a create | 3 cases |
| no check of a cleared document | new case only |
| state judged after the values | new case only |
| no `refuseSystemRows` in `setRecordOwner` | 1 case |
| count: reversed left out | 1 registry case |
| count: drafts counted | 2 registry cases |

`git diff` is empty for `owner.ts`, `numbering.ts` and `system-fields.ts`. `rights.ts`, `document-state.ts` and `index.ts` differ from the commit only by what is named above.

## What I ran

- Read the log of the full verify of the merge: `exit 0 in 3560 s`; 2,479 files and 106,750 tests passed, 34 files and 63 tests skipped. It ran before my change and the new function.
- Area, after all changes: records (documents, owner, rollup, check-write, may-write), db (documents, lifecycle, tenant tables), server (assistant actions, finance, csv, isolation part 15), permissions matrix part 15: 64 files, 1,724 tests, all passed.
- Slow purge of all tables, restore swap and guards, export of a moved tenant, `packages/api-contract`: 13 files, 188 tests, all passed.
- `pnpm typecheck`, `pnpm lint` and `pnpm check`: exit 0. `pnpm api:openapi`: no difference.
- `node tools/checks/frozen.mjs --reviewed`: before this report was written it missed only this report.

## What I read

CLAUDE.md; the parts of docs/design/part-15.md on tables, deletion and retention; the combined diff, and a comparison by script of each file both sides changed with both parents (`v1.json` by its parsed content). In full: rights, owner, numbering, system-fields, document-locks, document-state. In part: write, computed, documents, the rollup folder, ai/actions, csv-import, the restore swap and replay, lifecycle export and retained, portal access, migrations 1135 and 1510 to 1513, the changed tests, the CONTRACT lines and the T15D notes.

## Open points

1. The five changed files are not committed: `packages/records/src/index.ts`, `packages/records/src/store/document-state.ts`, `packages/records/src/store/rights.ts`, `packages/records/test/documents/dry-writes.test.ts`, `packages/records/test/documents/registry.test.ts`.
2. The full `pnpm verify` was not run again with them. My one-line repair in `rights.ts` was seen by nobody else.
3. The automatic deletion must call `countPostedDocuments`, and `RETAINED_ON_DELETION` needs its entry before the first posting.
