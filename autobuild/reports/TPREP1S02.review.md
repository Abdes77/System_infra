No changes needed.

# TPREP1S02 review: the tables

No fault found in the nine migrations, the manifest, the schema, the export columns or the tests. No code was changed, so the builder's full verify still is of this code.

## Commands I ran

- `node autobuild/steps/tprep1-checks.mjs report TPREP1S02`: exit 0. The builder's full verify is real and of this code.
- `node autobuild/steps/tprep1-checks.mjs both 'pnpm test <the five paths of "Done when" and the eight further ones of the brief>'`: tests exit 0 in 398 s (44 files, 1152 tests passed), typecheck, lint and check exit 0.
- `pnpm db:migrate`: exit 0, 0 files applied.
- `count.mjs --compare`: against the baseline from before the step only the two titles of `tenant-tables.test.ts` that hold the counts are gone; against the new baseline nothing.
- I did not run a whole verify (`TPREP1-common.md`, "For the reviewer").

## Checked

- **The triggers, by reading and with statements of my own** in `erp_dev`, as `erp_client` and as `erp_admin`, rolled back. On a locked checklist these are refused: `merge` on an answer, an upsert on the checklist, `truncate`, switching the trigger off, `session_replication_role`, a new id for the checklist. On an open one, raising the number and writing an answer in one statement works in both orders.
- **The ways past the triggers** are those of the brief and no more: the owner; the version raise as `erp_admin`, upwards and alone; `report_file_id` and `small_file_id` once and alone; the mark of a removal, for deletes only, never for a published version. No foreign key cascades.
- **A change of `app.tenant_id` inside a statement**: an insert is left to row security, whose check comes after the trigger; an update compares the two rows; a checklist that is hidden is refused.
- **Lock and save at once**: `for no key update` is the lock the update of `locked_at` takes, and the query reads the row anew after waiting. By reading, the tests would fail with a weaker lock: they wait until each session is really blocked. I did not try that by changing the function.
- **Restore**: the raise gives answers a number no higher than the checklists', the history keeps its numbers, the reason in `HARMLESS_KEYS` holds for an answer given after a restore. For rows deleted for good it needs the two lines in `REMOVALS`, which the brief of S06 has.
- **Sizes and enumerations** against design 4 and `CHECKLIST_LIMITS` of `@erp/preparation`: item keys, note, text, document, states, reasons; the page sizes of the restore.
- The `Decision:` lines of the builder, the added column `checklist_reports.checklist_version` included: agreed.
- No frozen contract file and no path under "Do not change" was changed, by the step or by me. No copied file, no secret, no stub.

## For later steps

- S04: the database lets a checklist refer to a version that is still a draft, and a draft can change or, when nothing refers to it, go. `startChecklist` must take published versions only, also for an exact `versionId`.
- S03: `type_ids` and `class_keys` have no limit in the database, and a `name` over 64 kB is refused there with `23514`. The procedure has to limit all three.
- The red run of `apps/client/test/shared-list.test.tsx` in the builder's report is outside this step. I did not look into it.
