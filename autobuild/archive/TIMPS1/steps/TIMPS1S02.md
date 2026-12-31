# TIMPS1S02 · The nine tables

## Outcome

A workspace's database has a protected place for projects, runs, source files, staged rows, links and the ledger
of what an import wrote. The tables hold everything the later tracks (TIMPS, TIMPS2, TIMPVW, TIMPU, TIMPD, TIMPCP,
TIMPF) write, so none of them needs a migration of them. A restore of a workspace knows what to do with each.

## Read

- **autobuild/CORRECTIONS.md first, if it exists. It wins over the design and over this brief**: apply every line
  that names a migration, a table, a column or a check, also lines added after this brief was written.
- docs/design/part-40-core.md section 3 whole (columns, keys, checks, indexes, restore classes)
- docs/HOWTO.md: "Add a migration", "Add a tenant table"
- packages/db/migrations/tenant/0621_imports.sql (form), packages/db/src/tenant-tables.ts,
  packages/db/src/schema/tenant.ts, packages/db/test/{tenant-tables.test.ts,tenant-rows.ts,client-role.extras.json}
- docs/ARCHITECTURE.md, the paragraph "The manifests." (search `RESTORE_OUTSIDE`)

## Owns

- packages/db/migrations/tenant/`4000_intake_projects.sql`, `4001_intake_sources.sql`, `4002_intake_rows.sql`,
  `4003_intake_links.sql`. No other number; `4004` is for a later repair. No online step.
- packages/db/src/tenant-tables.ts, packages/db/src/schema/tenant.ts, packages/db/test/tenant-tables.test.ts (the pinned
  lists), packages/db/test/tenant-rows.ts, packages/db/test/client-role.extras.json, packages/db/test/intake-tables.test.ts (new)
- docs/HOWTO.md, "Add a tenant table": the sentence on `transient`; the same in docs/ARCHITECTURE.md, "The manifests."

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- packages/db/test/contract/**, packages/db/migrations/platform/**; every existing migration.

## Interfaces

Build section 3 exactly. The points most easily missed, as corrected:

- **4000** `intake_projects.plan_to_ask jsonb not null default '[]'` beside `plan_open`. `source_kind` allows only
  `files` and `connector` (a project of documents is `files`). `source_config` is a plain `jsonb`, `{ source, params,
  objects, account }`, `account` `{ id, label }` or null: no column more for the account.
- **4000** the kinds of `intake_runs` are eight, in a constraint **named `intake_runs_kind_check`**: `collect`,
  `preview`, `load`, `changes`, `undo`, `extract`, `people`, `files`. There is no `document`. States with `paused`; the
  unique partial index lets one run a project be `queued`, `running` or `paused`; `sets_off` is a subset of the five
  noise kinds of C7. `cursor` and `progress`: a check that each is a JSON object and `octet_length(<column>::text) <= 1048576`: the
  one measure of that size, which S04 uses too.
- **4001** `intake_source_info.kind` allows `fields`, `pipelines`, `users`, `files`, `deleted`. `deleted` holds, a page a
  row, a list of the ids of an object's rows the source reports as gone; the core never reads it.
- **4002** `intake_rows.places jsonb`: null, or an array in the order of `cells` (check: null or a JSON array).
  `read_id` is null for files and for documents; the unique index on it is partial.
- **4003** `intake_writes.pass` 1 to 4 (1 the row, 2 references to its own object, 3 owner or person field, 4 files).
  `import_id` and `line` may be null, as they are for 3 and 4; `object_no` and `row_no` are 0 when staging is gone.
- Every table: `tenant_id` first in the key, `select tenant_fn.protect('tenant.<name>')`, the default grants, a comment
  on each column that holds personal data.
- **Restore classes**: `restore`: intake_projects, intake_runs, intake_sources, intake_links, intake_writes.
  `transient`: intake_objects, intake_rows, intake_keys, intake_source_info. The pins move with them:
  `TRANSIENT_TABLES` from 2 to 6 names, 50 `restore` to 55, "two transient" to six, in every place the test counts;
  the title and the comment above say why, as earlier tracks did. The counts are corrected, never loosened. If `main`
  brought other tables meanwhile, count from what the file says now.
- HOWTO and ARCHITECTURE: `transient` is no longer only the restore's own rows. Also working rows that can be read
  again from their source, which a restore neither copies nor empties; such a table needs a replay hook that marks
  what no longer fits (here `intake.stop`, TIMPS1S10b).
- Row factories: each row valid on its own, with its parents where a test needs them, text with the tenant's mark. The restore's tests fill
  every `restore` table from them and expect the live rows to equal the snapshot, so they are rows the hook `intake.stop` leaves alone:
  run `done`, source not `staged` (`uploaded`), `preview_run_id` null, `plan_to_ask` `[]`. Say so in a comment there.

If the design's section 3 and CORRECTIONS.md leave something open, choose the reading that lets the later tracks in
section 10 write what they need, and add a `- TIMPS1S02:` line to docs/DECISIONS.md, "Final build, track TIMPS1".

**Rule 14.** Nothing here fits a package: plain SQL in the house's form. Say so in the report.

## Done when

- `pnpm db:migrate` exits 0, and a second run changes nothing
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/intake-tables.test.ts
  packages/db/test/contract/client-role.test.ts packages/server/test/isolation/client-role.test.ts` passes. The new file
  proves from the catalog, per table: key, columns with type and default, each index; and by inserts: every allowed
  value of each check and one refused (`cursor` and `progress` at 1,048,576 bytes and one over), the second active run refused, the eight kinds and `document` refused, an
  oversized `progress` refused, a row of tenant B neither seen nor written with A's id set
- `pnpm test packages/server/test/isolation/tables.test.ts` passes with a case for each of the nine tables
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `Corrections applied:` (every line of CORRECTIONS.md that touches a table, with where) and the
  `Verify:` line

## Out of scope

- Code that reads or writes the tables (S04 on); the restore hook and `REPLAY_REQUIRED` (S10b); 4050 (TIMPU).

## Note for the reviewer

Tenant isolation (docs/REQUIREMENTS.md section 12). Compare every column with section 3 and every line of
CORRECTIONS.md yourself; a wrong column here costs seven tracks a migration.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S02.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S02` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S02` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
