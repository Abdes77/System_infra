# TPREP1S02 · The tables

## Outcome

Nine tables hold templates, checklists, answers, photos, history, reports of the moment and what was erased. The database itself refuses a change of a published version and of a locked checklist, and a tenant restore and the deletion of a company still go through.

## Begin here: the code is written, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only: `git apply --exclude='autobuild/*' autobuild/failed/TPREP1S02-ahead.patch`. It is a draft, not a finished step: read it against this brief, repair it, run everything. What it still owes:

- `pnpm db:migrate` twice (the second changes nothing), then every test of "Done when".
- Also `packages/db/test/contract/sql-isolation.test.ts`, `packages/db/test/contract/client-role.test.ts`, `packages/server/test/isolation/client-role.test.ts`, `packages/server/test/isolation/lifecycle.test.ts`, `packages/db/test/lifecycle/purge.test.ts`, `packages/db/test/restore/functions.test.ts`, `packages/db/test/tenant/base-tables.test.ts`, `packages/server-admin/test/export-delete`.
- `--only check` reads the migrations with squawk for the first time. The count baseline: two titles changed, two test files are new.
- Look closely at the cases "a lock and a save at once" (about 12 connections at once) and at the one that switches `app.tenant_id` inside a statement.
- Its decisions, to be judged and written as `Decision:` lines: refusals `P0001` `CHECKLIST_VERSION_PUBLISHED` and `CHECKLIST_LOCKED`, `23503` `CHECKLIST_MISSING`, `42501` for a change of tenant; the guard locks the checklist row `for no key update`; the mark `erp.checklist_removal` = `on` lets rows be deleted, never updated, and never a published version; no foreign key cascades; `checklist_reports.checklist_version` (not null) added, because a report is reused only for the checklist's present version.
- Name in your report what later steps must respect: take the checklist row before answers, photos or history; `state`, `locked_*`, `completed_*` and `report_file_id` rules of the triggers.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` section 4 (rows 5000 to 5007 and "Restore and deletion of a company"); `autobuild/SPEC.md` Q50.102
- HOWTO "Add a tenant table" (all five points) and "Add a migration"; `packages/db/migrations/tenant/0250_records_storage_state.sql` (the trigger that lets `erp_migrator` through); `4600_assistant_settings.sql` or `4640_shared_screens.sql` for today's form
- `packages/server-admin/src/restore/versions.ts` whole; `packages/server-admin/test/restore/swap-support.ts` (`VERSIONED`), `record-version.test.ts` whole from "every restored table with a version and a fixed key" to its end
- `packages/db/src/tenant-tables.ts`, `packages/db/test/{tenant-tables.test.ts,tenant-rows.ts,client-role.extras.json}`

## Owns

- `packages/db/migrations/tenant/5000_*.sql` to `5008_*.sql`, `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`
- `packages/db/test/checklists-tables.test.ts` (new); lines in `tenant-rows.ts`, `client-role.extras.json`, the counts of `tenant-tables.test.ts` (today keep 74, restore 65: eight more `restore`, one more `keep`)
- `packages/server-admin/src/lifecycle/export-columns.ts`; one line in `HARMLESS_KEYS` of `restore/versions.ts`, three in `VERSIONED` of `test/restore/swap-support.ts`; `packages/server-admin/test/restore/checklists.test.ts` (new)

## Do not change

- `tenant_fn.restore_swap`, `tenant_fn.purge_tenant`, `raiseVersions`; existing migrations; tables of others; `packages/preparation`.

## Interfaces

- Columns as the design's table, with three corrections the code asks for:
  1. **The version raise of a restore meets the lock.** After the swap `raiseVersions` sets every whole-number column `version` outside a primary key, as `erp_admin`, not as `erp_migrator`. The triggers therefore let exactly one change through for `current_user = 'erp_admin'`: `version` goes up and every other column is the same. A test does the raise on a locked checklist with answers.
  2. `checklist_answer_history` calls its column **`answer_version`**, never `version`: the raise would give every row of the history one number.
  3. `checklist_photos` has one more column, `small_file_id` (null: not made yet), the small picture the report prints (S11a). Like `report_file_id` it may go from null to a value on a locked checklist, once.
- The mark of a removal: the triggers ask `current_setting('erp.checklist_removal', true) = 'on'`; it is set with `set_config(…, true)` for one transaction, by one file that S06 makes. No other way past them, for `erp_client` and `erp_admin` alike.
- The trigger on answers, history and photos looks at the parent's `locked_at` and takes a lock that a lock under way must wait for (say in the migration's comment which one, and test the two at once).
- **The number of an answer is no counter of its own.** Every save raises `checklists.version`, and an answer that is new or changed takes that number as its `version` (S05 builds it). A restore raises `checklists.version` above every number the company ever had there, so an answer given after the restore never gets a number an old device can hold, also where the answer's row is gone. Hence the line for `checklist_answers` in `HARMLESS_KEYS`, with this true reason: "an answer takes its version from its checklist's counter, which the restore raises, so a base read before never fits an answer given after it". Not in `EMPTY_FORMS`. The migration's comment says the same, and no default of 1 stands on that column.
- `REMOVALS` stays as it is here: `record-version.test.ts` wants it to equal the tables with a literal `delete from tenant.<table>` in the code, and the first of ours comes in S06, with its lines.
- **`checklist_reports` (5008, `restore`; not in the design)**: the reports of checklists that are not locked, which S11 writes. Rows of their own because `print_outputs` asks for a page, lists its rows in `print.*` and lets them be attached: `id`, `checklist_id`, `user_id`, `perm_version`, `lang`, `state` (`making`, `done`, `failed`), `error`, `file_id`, `size`, `created_at`, `finished_at`, `expires_at`. No title, no record. The app may insert, update and delete; the lock of a checklist does not concern this table.
- `preparation_erasures` (`keep`): `kind`, `key`, `at`, `by`, key `(tenant_id, kind, key, at)`, so that an address erased, entered again and erased again has both times; `erp_client` and `erp_admin` may insert and read, not change or delete. Its line in `REPLAY_REQUIRED` comes with the hook in S10, in the same commit as it.
- Constraints for the enumerations of the design; `file_id` unique per tenant; indexes for: checklists of a subject, photos and answers of a checklist, `origin_key` unique per tenant, `checklist_subjects` by checklist; reports by checklist and by `expires_at`.

## Done when

- `pnpm test packages/db/test/checklists-tables.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/isolation/tables.test.ts packages/server/test/export/export-secrets.test.ts packages/server-admin/test/restore` passes
- as the app and as staff: a published version, a locked checklist, its answers, history and photos cannot be changed, added to or deleted; `report_file_id` and `small_file_id` go from null once
- `restore_swap` with the raise behind it, and `purge_tenant`, go through for a company with a published version and a locked checklist that has answers, history and photos; nothing of ours is left after the second
- a lock and a save of an answer at once: never an answer written after the lock
- `pnpm db:migrate` twice changes nothing the second time; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Any procedure, the erasure itself, the hook of the restore (S10), tables 5010 and later.
