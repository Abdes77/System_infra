# TUP2S02 · The tables of own fields and own values, with every list they enter

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S02, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S02.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Export:`, `Restore:`, `Reached by:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

Two tenant tables hold own fields and own values. Deletion, restore and export of a workspace are decided and proven for both: they are **in** the company's full export (C47-4, the owner's default) and come back with a restore. No code writes them yet.

## Read

- autobuild/SPEC.md, "Rules that hold for every step", Q47.202, Q47.208 with their lines "Plan:"
- docs/HOWTO.md: "Add a part of the personal layer" (The table), "Add a tenant table", "Add a migration"
- packages/db/migrations/tenant/4700_personal_users.sql; packages/db/src/schema/tenant.ts (`personalUsers`), packages/db/src/personal.ts (`OWNER_COLUMN` has both tables already), packages/db/src/tenant-tables.ts (`TENANT_TABLES`, `UNEXPORTED_PERSONAL_TABLES`); packages/db/test/personal-users-table.test.ts (the form of the table's test)
- packages/server-admin/src/lifecycle/export-columns.ts lines 1 to 40, packages/server-admin/src/lifecycle/export.ts lines 43 to 60 and 255 to 300; packages/server-admin/test/export-delete/personal-layer.test.ts, export-delete.test.ts lines 85 to 100; packages/server/test/export/export-secrets.test.ts lines 540 to 600
- packages/server/test/isolation/world.ts around line 1465, packages/server/test/isolation-inputs/types.ts, packages/server/test/personal/world.test.ts

## Owns

- packages/db/migrations/tenant/4720_personal_fields.sql and 4721_personal_values.sql; the tables' lines in packages/db/src/schema/tenant.ts, packages/db/src/tenant-tables.ts, packages/db/test/tenant-rows.ts, client-role.extras.json, tenant-tables.test.ts (its count: two more `restore` than now)
- packages/server-admin/src/lifecycle/export-columns.ts (two lines), export.ts (the feed line below and the comments that are no longer true)
- packages/server-admin/test/export-delete/personal-layer.test.ts, packages/server/test/isolation/world.ts and isolation-inputs/types.ts, packages/server/test/personal/world.test.ts
- packages/db/test/personal-fields-table.test.ts, personal-values-table.test.ts (new); docs/DECISIONS.md (`- TUP2S02:`), docs/ARCHITECTURE.md (the two rows of the table list near `personal_users`), docs/HOWTO.md (the sentence on `NAMING_FILES`, if it proves wrong)

## Interfaces

**4720 `tenant.personal_fields`**: `tenant_id`, `id`, `user_id`, `type_id` uuid; `label`, `field_type` text; `options` jsonb default `'[]'`; `position` int; `removed_at` timestamptz null; `command_id` uuid; `created_at`. Key `(tenant_id, id)`; unique `(tenant_id, user_id, command_id)`; index `(tenant_id, user_id, type_id)`. Named checks: label 1 to 80 characters, `field_type` one of the twelve of `PERSONAL_FIELD_TYPES` (a case compares the two lists), `position >= 0`, `jsonb_typeof(options) = 'array'`, `octet_length(options::text) <= 32768`.
**4721 `tenant.personal_values`**: `tenant_id`, `type_id`, `record_id`, `user_id` uuid; `data` jsonb (field id to value); `lost_since` timestamptz null; `updated_at`. Key `(tenant_id, type_id, record_id, user_id)`; index `(tenant_id, user_id, type_id, record_id)`. Named checks: `jsonb_typeof(data) = 'object'`, `data <> '{}'`, `octet_length(data::text) <= 65536` (`personal_values_data_size`; the limit people meet is 16 KB of JSON, TUP2S03; `jsonb::text` is longer, a number like `1e-300` by far).
Both: `tenant_fn.protect`, no other policy, no foreign key, no trigger, **no column named `version`** (a restore would renumber it). Do not name an index of another shape: KUP6 asks for index scans only.

- `TENANT_TABLES`: `{ restore: 'restore' }` for both. `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`) is not in `main` while track TS6D is not: look again; when it is there, `personal_values` is `append` by `updated_at` and `personal_fields` is `whole`.
- **Export, decided:** each table gets its line in `TENANT_COLUMNS` with every column, `user_id` included, and neither goes into `UNEXPORTED_PERSONAL_TABLES`; the comment there says why `personal_users` stays out and these two do not. Whose field it is, a reader of the archive tells by `user_id`, the id that stands beside the name and address of each member in the archive's own sign-in rows (`exportAuthRows`, packages/server-admin/src/auth/tenant-data.ts: `user_name`, `user_email`); a case joins the two. Of somebody who left less than 30 days ago the archive holds the id alone. The keys in that file stand without quotes, as the others do: the check `personal-tables` lets no string there name a personal table; if it refuses the file all the same, add it to `NAMING_FILES`, which the independent review reads.
- **`EXPORT_RULE` stays 1, on one condition:** its comment raises it when something that was in the archive is taken out. Two tables come in; the cut below takes a row out only if `main` ever wrote one, and on 31 December it wrote none (the settings write the subject `personal` without a user, which stays in). Ask again when you start: does `git grep -nE "subject: 'personal'|PERSONAL_SUBJECT" origin/main -- 'packages/*/src'` show a writer that also names a **user** (TUP1 and TUP3 bring some), while `git grep -c "ROWS_KEPT_OUT" origin/main -- packages/server-admin/src/lifecycle/export.ts` and the lines there show no cut of `change_log`? Then archives with such rows were made and the cut takes them out: **`EXPORT_RULE` becomes 2.** Else 1. The DECISIONS line and `Export:` say which and what was found.
- **The change feed:** a member's own change will write a `change_log` row with subject `personal` and the user. The archive must not hold it, as it holds no `personal.*` event. Add to `ABOUT_PERSONAL` the line `feed: `t.user_id is not null and coalesce(t.subject, '') = 'personal'`,` and to `ROWS_KEPT_OUT` the entry `['change_log', ABOUT_PERSONAL.feed],`, letter for letter: track TUP3 adds the same two lines, so whoever lands second has nothing to join. **TUP1 writes such rows and its branch has no such cut:** write under `Export:` that TUP1 needs both lines too, for the chain session. A setting's own row (no user) stays in.
- **Hidden audit rows stay out** of the archive exactly as TUP5S09 left them (`hiddenFromTenant`, `personal.*` events, `restoreCut`).

**World:** each world's owner gets one own field (label with the sentinel), one value row on the world's record (value with the sentinel), and the mark `has_fields`; ids `personalFieldId`, `sparePersonalFieldId`. `world.test.ts` expects `has_fields: false` today: it becomes true, and the statement that shows that the fingerprint sees a change sets `has_pages`. Track TUP3 changes the same case the other way round (it sets `has_pages` in the world and `has_fields` in the case): whoever lands second sets a label of one of the tables instead. Name this join in the report.

**Reached by** (one named test each): the deletion of a workspace (`export-delete.test.ts`, "deletes A completely", with rows in both tables), the restore (`swap.test.ts` or `other-tenants.test.ts`: a field and a value of the point are back, those made since are gone), the catalog tests of `tenant-tables.test.ts`.

Tests, titles `personal_fields <n>: ...` (at least 9) and `personal_values <n>: ...` (at least 8): columns, key, unique, the index used by a statement with `ownRows`, one policy, another tenant sees and changes nothing, each named check just below and above. In personal-layer.test.ts `full export <n>: ...` (at least 5): both tables with every column and the sentinel; whose field; `personal_users` still out and named in `leftOut`; no hidden audit row, `personal.*` event or personal feed row; the row of a setting still in.

## Done when

- `pnpm db:migrate` twice exits 0; `node tools/checks/personal-tables.mjs` passes
- `pnpm test packages/db/test/personal-fields-table.test.ts packages/db/test/personal-values-table.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/personal/world.test.ts packages/server/test/export/export-secrets.test.ts` passes
- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/other-tenants.test.ts` passes, no old case changed but for its lists
- `pnpm test:contract packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts` passes
- typecheck, then lint, then check pass; the report has the lines named in the gate note

## What must not change

packages/db/src/personal.ts, `hiddenFromTenant`, the record tables, any older migration, a frozen test.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S02.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: a column missing in `TENANT_COLUMNS`; one of the tables in `UNEXPORTED_PERSONAL_TABLES`; the `change_log` line gone; `tenant_fn.protect` missing from 4721; the restore kind `keep`; an own field without its mark in the world.
Read besides: line by line the two migrations and every line that names the tables. Can anything a tenant's admin reads inside the app (log, a restore's counts, the manifest) tell that a colleague has an own field?

## Out of scope

- Any statement of the product on the tables (TUP2S03), the sweep, one person's export (TUP2S06).
