# TADQS04 · [free] The table

- Requirement: Q41.1542. Needs TADQS01.

## Outcome

`tenant.ads_business_profiles` exists: one row per tenant, protected, with checks that keep anything but the settled shape out.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3; `autobuild/SPEC.md`, "What is stored" (Q41.1542)
- `packages/db/migrations/tenant/3730_schedule_calendars.sql`, `packages/db/test/schedule-calendars.test.ts` and `scheduleCalendars` in `packages/db/src/schema/tenant.ts` (the pattern of all three)
- `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts`; the end of `packages/server/src/connectors/uses.ts`; `packages/server/test/connectors/uses.test.ts`, U-10b
- `docs/HOWTO.md`, "Add a migration", "Add a tenant table", "Say that your module uses a connection"

## Owns

- `packages/db/migrations/tenant/4195_ads_business_profiles.sql`
- `packages/db/src/tenant-tables.ts`, `packages/db/src/schema/tenant.ts`
- `packages/db/test/{tenant-rows,tenant-tables.test,ads-business-profiles.test}.ts`, `packages/db/test/client-role.extras.json`
- `packages/server/src/connectors/uses.ts`, `packages/server/test/connectors/uses.test.ts`

## Interfaces and what is settled

- Columns: `tenant_id uuid` (the primary key), `connection_id uuid not null`, `location_id text` (`^[0-9]{1,25}$`), `state text not null`, `candidates jsonb`, `more boolean not null default false`, `listed_at`, `facts jsonb`, `read_at`, `next_read_at`,
  `asked_at`, **`tried_at`** (when the last try ended; the spec does not name it, "at most once an hour" cannot be kept without it), `missing_at`, `error_code text` (`^[a-z0-9_]{1,64}$`), `version int not null default 1`, `created_at`, `updated_at`. All times
  `timestamptz`; only the last two have a default.
- Checks: `state` is one of the seven; `candidates` is an object of at most 65,536 bytes as text, `facts` an object of at most 32,768; `facts` only with `read_at` and only in `ready` or `failed`; `candidates` only with `listed_at` and only in `listing` or `choose`;
  `version` at least 1. The check of a jsonb type stands before anything that reads inside.
- No foreign key to `integration_connections` (as the calendar's row): a removed connection is found by the job.
- `TENANT_TABLES`: `keep`, with the reason in one line (a copy of an outside answer with an end date; a restore must not bring an old one back). `tenant-tables.test.ts` counts the `keep` tables: 64 and 62 become 65 and 63, in the titles too, with TADQ named there. A
  row factory with state `ready`, facts and all times. The description in `packages/db/src/schema/tenant.ts`, like its neighbours.
- **This brief says so, as `docs/contracts/tenancy.md` 1.2 asks:** `client-role.extras.json` gets the line `"SELECT, INSERT, UPDATE, DELETE on tenant.ads_business_profiles"` beside its neighbours, nothing more. The contract file itself does not change.
- A test of `main` asks for `defineConnectionUse(tableUse('advertising_business_profile', 'ads_business_profiles'))` at the end of `uses.ts`; one case beside U-10b. So a person who removes the connection is told that something uses it.
- 4195 and no other number. Once it is on `origin` it is never edited: read it twice.

## Done when

- `ads-business-profiles.test.ts`: every check refuses its bad value and takes the good one at its limit, in every tenant database of the test and split targets; one tenant cannot read, change or delete the other's row; a second row of a tenant is refused
- `pnpm db:migrate` exits 0, also a second time
- `node autobuild/steps/tadq-checks.mjs tests - packages/db packages/server/test/connectors/uses.test.ts packages/server/test/isolation/connection-uses.test.ts` exits 0
- **gate:** `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`
- `node autobuild/steps/tadq-checks.mjs scope TADQS04` exits 0; the report has `Rule 14:` and `Provides:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Reading or writing the table from the server (TADQS05).

## Review

Fable looks at this file again in TADQS12: tenant isolation. Can every line of the table "States" be stored, and nothing that no line allows?
