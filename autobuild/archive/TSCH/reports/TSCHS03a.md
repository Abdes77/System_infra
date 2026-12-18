STATUS: DONE

# TSCHS03a · Schedule tenant tables

Built: tenant migrations `3720_schedule_settings.sql`, `3721_schedule_holds.sql`,
`3723_schedule_connector_calls_source.sql`, `3724_schedule_calendly.sql` (no extension, no
exclusion constraint, no foreign key). They come with Drizzle descriptions (and the
`connector_calls` check updated to the eight-value union), row factories, `client-role.extras.json`
lines, `TENANT_TABLES` entries (`schedule_settings` restore, `schedule_holds` restore,
`schedule_calendly` keep), the test `packages/db/test/schedule-tables.test.ts`, and the check
`tools/checks/connector-call-sources.mjs` with its entry in `index.json` and the fixture
`tools/checks/fixtures/connector-call-sources/partial-union/`.

## Done when

- `pnpm verify` exits 0. The run ended `verify: ok in 842.3 s` (typecheck ok, lint ok, check ok,
  test ok, `exit=0`). An earlier run failed only on biome formatting of my new files; I fixed it
  with `biome check --write` and ran verify again in full.
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice: the first run on an empty
  erp_dev printed `migrate: ok, 97 file(s) applied` and the second `ok, 0 file(s) applied`. On the
  filled erp_test the first run applied 3720, 3721, 3723 and 3724 (`ok, 4 file(s) applied`) and the
  second printed `ok, 0 file(s) applied`. `pnpm check:migrations` printed `migrations ok: 97
  migration files`. `grep -il "create extension"` over the `372*` files matched nothing (grep exit
  status 2 because platform has no `372*` yet). The test also checks that no exclusion constraint
  and no `btree_gist` exist.
- `pnpm test packages/db/test/schedule-tables.test.ts`: `Tests 29 passed (29)`. It covers:
  - every check (bindings and rules: object and size; span; state; source; text lengths; route
    key length and alphabet, including a trailing newline; URI and error-code lengths) refusing a
    bad value with 23514, plus every value accepted at its limit, the defaults, and not-null
    columns giving 23502;
  - each unique key (settings and Calendly primary keys, the hold primary key,
    `schedule_holds_external_idx`, `schedule_holds_command_idx`) refusing a duplicate within one
    tenant (23505) and accepting the same key in another tenant;
  - the commandId index refusing a repeat with `created_by` null, and allowing it for another
    creator and for a null `command_id`;
  - `connector_calls` accepting each of the eight sources and refusing `calendly`, `Schedule` and
    `''`. The constraint is validated and holds exactly the eight values;
  - the index definitions (including `NULLS NOT DISTINCT`), primary keys starting with
    `tenant_id`, no foreign key, no exclusion constraint, and isolation between tenants A and B
    (42501 for another tenant's id).
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security`: `Tests 91 passed
  (91)`. `pnpm test:contract packages/db/test/contract/client-role.test.ts
  packages/db/test/contract/sql-isolation.test.ts`: `Test Files 2 passed (2)`, `Tests 31 passed
  (31)`.
- `node tools/checks/connector-call-sources.mjs` printed `connector-call-sources ok: 1
  migration(s) re-create connector_calls_source_check with all 8 sources`. On the fixture it fails
  with `3612_inbox_connector_calls_source.sql: connector_calls_source_check lacks 'datasource',
  'import', 'script', 'integrations', 'schedule'` (the text in `expect.txt`). `pnpm
  check:selftest` printed `selftest: connector-call-sources/partial-union fails as expected` and
  `selftest ok: 158 fixtures of 29 checks`.
- `pnpm kpi:k1 --gate` (in the background) printed `K1: 0 leaks (1509 cases, 0 failed; tenant
  tables covered 68 of 68; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`,
  exit 0. The three schedule tables are in the catalog, and their cases come from the row
  factories.
- `K4_STEP=TSCHS03a pnpm kpi:k4 --gate` (in the background) printed `K4: 0 failed of 5105
  requests … jobs: 1531 events counted, 0 lost, 0 run twice … target met`, exit 0.

## Deviations

- I changed `packages/db/test/tenant-tables.test.ts`, which is not in "Owns" but is needed to
  wire the work in. Its hard-coded counts of restore kinds went from 40 restore / 21 keep to 42 /
  22, as T08E did when it added its tables, and it now asserts the three schedule kinds. The
  reasons are recorded as `TSCHS03a (restore manifest)` lines in `docs/DECISIONS.md`. No assertion
  was removed or loosened.
- In Drizzle, `schedule_holds_command_idx` is declared without `nulls not distinct`, because
  drizzle-orm 0.45's index builder has no such option. The migration has it and the test asserts
  it. Recorded in `docs/DECISIONS.md`.
- I added `schedule_holds_calendar_event_id_len` beside the external-id length, since the brief
  says "text lengths at most 500" without naming the columns. Both text columns are covered.
- The check holds the eight sources as a fixed list `SOURCES`. A ninth source is added there.
  Recorded in `docs/DECISIONS.md`.
- No reuse-before-port line was needed: this step ports nothing, and the source's `bookings`
  table is already dropped by the plan's DECISIONS line.
- Rule 14 search: none. This is platform-specific schema and a small repository check, not a
  generic standard.

## Skipped

- None. No live check, account or key is involved.

UI deferred: none. This step has no screen.
