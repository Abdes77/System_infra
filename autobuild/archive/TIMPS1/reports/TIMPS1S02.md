STATUS: DONE

# TIMPS1S02 · The nine tables: migrations 4000 to 4003

Verify: exit 0 in 1421 s
Added to verify: 1.0 s

## Done when

- **`pnpm db:migrate` exits 0, and a second run changes nothing.** First run: `applied tenant/4000_intake_projects.sql`,
  `4001_intake_sources.sql`, `4002_intake_rows.sql`, `4003_intake_links.sql`, `migrate: ok, 4 file(s) applied`, exit 0.
  Second run: `migrate: ok, 0 file(s) applied`, exit 0.
- **`pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/intake-tables.test.ts
  packages/db/test/contract/client-role.test.ts packages/server/test/isolation/client-role.test.ts`**:
  `Test Files 4 passed (4)`, `Tests 88 passed (88)`. The new file `intake-tables.test.ts` (53 tests) proves
  - from the catalog, per table: every column in order with type, null and default; the key; each index with its condition;
    the checks by name; the commented columns; no foreign key; row security forced with the policy `tenant_isolation`;
  - by inserts as `erp_client`: every allowed value of each list and one refused, by the name of the check (the eight run kinds
    taken, `document` refused by `intake_runs_kind_check`); every bound at its limit and one over; `cursor` and `progress`
    taken at 1,048,576 bytes and refused at 1,048,577, and refused when the bytes but not the characters are over;
  - a second `queued`, `running` or `paused` run refused beside each of the three; the other unique indexes hold in a tenant
    and not across tenants; per table a row of B neither seen, changed, deleted nor written with A's id set.
- **`pnpm test packages/server/test/isolation/tables.test.ts`**: `Tests 408 passed (408)`; four cases for each of the nine tables.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.

## The full run

`pnpm verify` ran to its end twice.

1. First run: exit 1 after 1,599 s, three failures.
   - Two cases of `packages/server-admin/test/export-delete/export-delete.test.ts`: caused by this step. The test lists by hand
     the tables a staff archive leaves out, and the new `transient` tables were missing there. Corrected, see Deviations.
   - `packages/db/test/storage-default.test.ts`: its `afterAll` (drops scratch databases) passed the 10 s hook limit. Not
     touched by this step. Run alone it passed (4 of 4), and it passed in the second run. I read it as load; I did not look further.
2. Second run, after the last change of code: exit 0 in 1,421 s; the copy is `.tmp/timps1-verify-TIMPS1S02.json`.

Corrections applied:

Every line of `autobuild/CORRECTIONS.md` that touches a table:

- 1: `intake_source_info.kind` allows `fields`, `pipelines`, `users`, `files`, `deleted` (4001).
- 2: `intake_projects.source_config` is a plain `jsonb`; its form, `account` included, is in the comment; no extra column (4000).
- 3: `intake_runs_kind_check` with the eight kinds, no `document`; `source_kind` only `files` and `connector` (4000).
- 4: `intake_rows.places jsonb`, null or an array; `read_id` may be null, its unique index is partial (4002).
- 5: `cursor`, `progress`: a JSON object of at most 1,048,576 bytes by `octet_length(<column>::text)`; `counts`: a JSON object (4000).
  That no value of a row stands in them is the code's duty, stated in the migration.
- 6: `intake_projects.plan_to_ask jsonb not null default '[]'` (4000).
- 10: `intake_writes.pass` 1 to 4; `import_id` and `line` may be null (4003).
- 11: state `paused`, and it counts as active in `intake_runs_active_idx` (4000).
- 7, 8 and 9 touch no table.

## Built

- The four migrations; the Drizzle definitions in `packages/db/src/schema/tenant.ts`, compared with the catalog by the existing
  `packages/db/test/tenant/base-tables.test.ts`.
- `TENANT_TABLES`: five `restore`, four `transient`. The pins moved with them: 50 `restore` to 55, two `transient` to six.
- Row factories, whose rows the hook `intake.stop` will leave alone (run `done`, source `uploaded`, no preview, nothing to ask).
- The privileges of `erp_client` in `client-role.extras.json`; the `transient` text in `docs/HOWTO.md` and `docs/ARCHITECTURE.md`.

Rule 14: nothing was searched and no package was used. This is plain SQL in the house's form.

Deviations:

- Changed outside "Owns": `packages/server-admin/test/export-delete/export-delete.test.ts`. The design (section 3) leaves `transient`
  tables out of the staff export and the export already does so through `TRANSIENT_TABLES`; the test's own list was out of date.
  The four names are added; it still proves that each table holds rows and that none reaches the archive. The header comment of
  `packages/server-admin/src/procedures/export.ts` says the same now; no code changed there.
- `pageRows` 15 for `intake_projects` and 4 for `intake_runs`, not named in the brief: at the default of 500 rows a stage page of
  runs could reach about 1 GB, since `cursor` and `progress` may hold 1 MiB each.
- Checks added where section 3 states a bound or shape without the word check (`notices` at most 100, `issues` at most 20, `cells`
  an array, name and key lengths, `counts` an object, and so on). Shapes the design leaves to the code have none. Listed in
  `docs/DECISIONS.md`.
- Personal data is marked with `comment on column` in the database, which no earlier migration does.

## Open for a later step

- Until TIMPS1S10b adds the hook `intake.stop`, a restore leaves staging as it is, unmarked. Nothing writes these tables yet.

## For autobuild/UI_DEFERRED.md

- None.

Skipped:

- None.
