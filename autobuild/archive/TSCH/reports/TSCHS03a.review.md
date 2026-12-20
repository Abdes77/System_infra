# TSCHS03a review (independent; tenant isolation)

No changes needed.

The only edit: one row added to the end of the table in `autobuild/FABLE_OWED.md`, because the brief's
"For the reviewer" section asks for it:
`| TSCH | TSCHS03a | independent review of the schedule tenant tables (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.
The KPI runs rewrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.

Frozen contract files changed by the step: none. Nothing under `packages/*/test/contract/**` or
`docs/contracts/**` is in the diff.

## What I checked

- **Tenant isolation.**
  - Each primary key starts with `tenant_id`: `schedule_settings (tenant_id)`,
    `schedule_holds (tenant_id, booking_id)` and `schedule_calendly (tenant_id)`.
  - Each table is passed to `tenant_fn.protect`.
  - No table has a foreign key or an exclusion constraint, and no `372*` file creates an extension. Both
    the migrations and the test confirm this from `pg_constraint` and `pg_extension`.
  - The test shows that a row written in tenant A cannot be seen from tenant B. A row that carries
    another tenant's id is refused with 42501.
  - The three `client-role.extras.json` lines match the default grants, and the frozen client-role
    contract test passes.
- **Unique indexes are per tenant.**
  - `schedule_holds_external_idx` is `(tenant_id, external_id)` with `where external_id is not null`.
  - `schedule_holds_command_idx` is `(tenant_id, created_by, command_id) nulls not distinct`
    with `where command_id is not null`.
  - The test shows each one refuses a duplicate in one tenant and accepts the same key in another tenant.
    It also shows a repeat with `created_by` null is refused.
- **The brief's columns and checks.**
  - Columns, null rules and defaults match the brief.
  - Each check is present: object type and size for `bindings`/`rules` (8,192 and 16,384 bytes); span;
    state; source; text lengths of 500; route key `^[A-Za-z0-9_-]{43}$` (the test covers a trailing
    newline); URI 500; error code 64.
  - Each check has a refusal case in the test and an acceptance case at its limit.
- **Source union.**
  - `3723` drops the check, adds it back `not valid` with all eight values, then validates it.
  - The Drizzle `connectorCalls` check matches.
  - The test confirms one validated constraint holding exactly the eight values. Each value is accepted
    and `calendly`, `Schedule` and `''` are refused.
  - The TypeScript `ConnectorCallSource` is still `'test' | 'workflow'`. The brief leaves that to
    TSCHS06, so it is correct.
- **Restore kinds.** `schedule_settings` and `schedule_holds` are `restore`; `schedule_calendly` is
  `keep`. Each has its DECISIONS line. The counts in `tenant-tables.test.ts` were raised from 40/21
  to 42/22 and the test now asserts the three kinds, so nothing was loosened.
- **The `connector-call-sources` check.**
  - It skips `0801`, strips comments, and reads the last `check (source in (...))` of every other file
    that names the constraint.
  - It fails when that list lacks a value, and also when a file names the constraint but has no list.
  - Its fixture case `partial-union` fails with the text in `expect.txt`.
  - It is registered in `index.json`, and `check:selftest` runs it (158 fixtures of 29 checks).
- **Duplicates (builder rule 15).** None. No other tenant table on main holds schedule settings,
  holds or a Calendly link, and the connection is reused through `connection_id`.
- **Licences (reviewer rule 7).** No file was copied, so `THIRD_PARTY.md` needs no row.
- **Scope.** No code reads or writes the new tables. No platform route table was added (that is
  TSCHS03b). No UI.
- **Commands run, all exit 0.**
  - `pnpm db:migrate` and `pnpm db:migrate --target test`: both gave `0 file(s) applied` because the
    builder had already applied them.
  - `pnpm check:migrations`: 97 files.
  - `node tools/checks/connector-call-sources.mjs`.
  - `pnpm check:selftest`.
  - `pnpm test packages/db/test/schedule-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security`: 120 passed.
  - `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
  - `pnpm verify`: `verify: ok in 880.2 s`.
  - `pnpm kpi:k1 --gate`: 0 leaks, tenant tables covered 68 of 68.
  - `K4_STEP=TSCHS03a pnpm kpi:k4 --gate`: 0 failed of 5108, target met.

## Minor notes (no change)

- The comment in `3720_schedule_settings.sql` points to `packages/server/src/schedule/holds.ts`. That
  file does not exist yet; TSCHS05 creates it.
- The Drizzle description of `schedule_holds_command_idx` does not have `nulls not distinct`.
  drizzle-orm 0.45's index builder has no option for it. The migration does have it, and the
  test asserts it. This is recorded in DECISIONS.
