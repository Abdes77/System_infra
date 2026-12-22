# TS7CS01 · The two tables of the standbys (platform 3105)

**The one early step.** Tracks TS6A, TS6B and TS7A are not in this branch yet. This migration needs none of them: it references no table (`database_id` is "a registry id, or
'platform'", so there is no foreign key) and the migrator applies files in any order. Import nothing of those tracks and touch none of their files.

## Outcome

Platform migration `3105_database_standbys.sql` creates `platform.database_standbys` (one row per database that has a standby) and `platform.standby_credentials` (its sealed URLs), and
no application role can reach a credential (Q31.30; design 3.2). Later steps write the rows; people using the app notice nothing.

## Read

- autobuild/steps/TS7C-common.md section 1 and 3
- docs/design/part-31.md section 3.2 (the SQL); docs/HOWTO.md "Add a migration"
- packages/db/migrations/platform/3791_module_setting_presets.sql (header style); packages/db/test/schedule-routes.test.ts lines 1 to 75 (`withConn`, `failure`, the 42501 pattern)

## Owns

- packages/db/migrations/platform/3105_database_standbys.sql, packages/db/test/platform/database-standbys.test.ts (new); docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/db/src/** (the Drizzle description comes in TS7CS03, after the merge: TS6A and TS6B both change `schema/platform.ts`), docs/contracts/** (tenancy §1.7 also: TS6A changes the same line), every other file

## Interfaces

The two `create table` statements and `revoke all on platform.standby_credentials from erp_admin;` exactly as design 3.2, and one line more, because the design says "the migrator writes both" and the default
privileges of schema `platform` would let `erp_admin` write the first table:
`revoke insert, update, delete, truncate on platform.database_standbys from erp_admin;`
`erp_admin` keeps `SELECT` on `platform.database_standbys`. The header says what the tables hold, that a sealed value opens only with the additional data
`erp-standby-credential:v1:<database id>:<role>` (TS7CS03), that both tables are copied to the platform's standby on purpose (after a disaster the registry is read there), and why there is no foreign key.
Tried on 22 December 2026 on the local server as `erp_migrator`: it applies, and `erp_admin` is left with `SELECT` on the first table only; `squawk` gives one piece of advice (`int`), which is no gate.

## Tests (`database-standbys.test.ts`, ordinary: it uses the shared test platform database)

Rows of the test have ids `ts7c_<hex>` and are deleted in `afterAll`. Cases: `erp_client` and `erp_admin` get `42501` on `platform.standby_credentials` for `select`, `insert`, `update`, `delete`, `truncate`;
`erp_admin` reads `platform.database_standbys` and gets `42501` for each write there; `erp_client` gets `42501` on it for every verb; `PUBLIC` and `erp_dispatch` hold nothing on either; the defaults
(`state` `preparing`, `provider_ref` `{}`); each check constraint refuses a wrong value (`host`, `state`, a `provider_ref` that is a list, a `role` in upper case); one credential per database and role; both tables have a primary key (logical
replication needs it); `'platform'` is accepted as `database_id`.

## Done when

- `node autobuild/steps/ts7c-checks.mjs early` prints ok
- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/platform/database-standbys.test.ts:10` prints ok
- `pnpm db:migrate && pnpm db:migrate` exits 0 (the second run applies nothing)
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify` (it contains `check:migrations`)
- docs/DECISIONS.md has the line `- TS7CS01: ...` for the added revoke on `platform.database_standbys`
- the report has the line `Plan changes needed: none` (or what later briefs must know)

The gate also runs `pnpm kpi:k4 --gate` (K4, about 3 minutes); you need not.

## Out of scope

Sealing, reading or writing rows (TS7CS03), the sentence in docs/contracts/tenancy.md (TS7CS03), `pnpm db:migrate --all` (track TS6B). Rule 14: no search.
