Mark: **free**. Its foreign keys go to `platform.tenants` only. The migrator (`packages/db/src/migrate.ts`) applies every file that
is not recorded yet, whatever its number, and `check:migrations` knows no order; so 4180 may be in a database before 4100 to 4122.
It leaves `main` of 23 December 2026 green on its own.

# TADOS03 · Platform tables

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1901 Q41.1903 Q41.1904`
- Beside: TADOS02a, which is built in a worktree; no file in common. You do not run `save` (contract section 1)

## Outcome

The seven platform tables of the overview exist with their checks, indexes and rights; a deleted tenant leaves nothing in them, and
a tenant restore knows what to do with them.

## Read

- `autobuild/steps/TADO-contract.md`, sections 1, 2, 5, 6
- `docs/HOWTO.md`: "Add a migration", "Add a table that names a tenant outside schema tenant"
- `packages/db/migrations/platform/1110_fleet_health.sql` and `packages/server-admin/test/fleet/schema.test.ts` (the pattern: tables
  of the staff side, read from the catalog)
- `packages/db/src/schema/platform.ts` lines 1 to 60 and 290 to 365 (form of a table with checks and indexes)
- `packages/server-admin/src/restore/outside.ts`; `packages/server-admin/test/export-delete/export-delete.test.ts` lines 790 to 880
  (a case of deletion)
- `WireErrorClass` in `packages/ads-wire-meta/src/wire.ts` lines 29 to 40

## Owns

- `packages/db/migrations/platform/4180_ads_overview.sql`
- `packages/db/test/ads-overview-tables.test.ts`
- added lines: `packages/db/src/schema/platform.ts`, `packages/server-admin/src/restore/outside.ts` (four entries),
  `packages/server-admin/test/export-delete/export-delete.test.ts` (one case), `docs/DECISIONS.md`

## Do not change

- `packages/db/test/contract/**`; any other migration; `packages/db/test/client-role.extras.json` (the client gets nothing).

## Interfaces and what is settled

- Tables, columns, types, keys and indexes exactly as Q41.1901 names them, with its table of what may be null. The three sort
  indexes use the same expressions the lists will use; the four list indexes of `ads_change_index` and the partial one for the pass
  as written there.
- Platform keys are checked to the six `google, meta, microsoft, tiktok, linkedin, amazon`; `ads_platform_facts` and
  `ads_quota_slots` the same. The list stands as a literal: TADH's constant is not in `main`.
- `state`, `stopped_by`, `health` of the overview and `problem` are closed lists (null allowed). Codes of other tracks (`mode`,
  `kind`, `basis`, `reason`, `state`, `wait_reason` of the index) are checked only to `^[a-z][a-z0-9_]{0,59}$`, because their lists
  are not in `main`. `error_class`: the eleven words of `WireErrorClass` and `other`. `error_code`: 1 to 100 characters of
  `A-Za-z0-9_.:/-`; the closed forms per platform are code (TADOS06).
- `health_rank` is a stored generated column. Counts and amounts are `>= 0`. `updated_at` is set by the writer, as everywhere on the
  platform side.
- The migration inserts five rows of `ads_platform_facts` (`google` with `daily_limit` 15,000, the others null; none for `amazon`)
  and the one row of `ads_overview_state`. `daily_limit` stays in 4180 although TADR will have the same number (contract section 2).
- Rights: nothing for `erp_client`; `erp_admin` as the default privileges of `0001` give them. No `grant` is needed; the test proves
  both.
- All seven are also declared in `packages/db/src/schema/platform.ts`; a comment there names migration 4180.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test` run twice; the second time applies nothing
- `ads-overview-tables.test.ts` reads the catalog: columns, types, nullability, checks, indexes, foreign keys with `on delete
  cascade`, both rights (`erp_client` gets 42501 on each of the seven), the rank for each health and for null, the seeded rows; one
  value outside each check is refused
- a row with only its key and `tried_at` goes into `ads_stop_checks` and shows null, not 0; a row of `ads_overview` with only
  `tenant_id`, `health` and `reasons` goes in
- a case migrates a scratch folder in which a file with a lower number arrives after 4180 (form:
  `packages/db/test/migrate/migrate.test.ts`), or the report names the existing test that proves it
- `export-delete.test.ts`: the rows of a deleted tenant are gone from the four tables that name one, those of another tenant are
  untouched
- `pnpm test packages/db packages/server-admin/test/restore packages/server-admin/test/export-delete` and `pnpm kpi:k1 --gate` pass
- the gate's other commands exit 0 (contract section 1). The session runs the full `pnpm verify` when both steps are built

## Out of scope

- `4181` and `4182` (TADOS07); anything that reads or writes the tables.

## Review

By an agent that did not see the work, on Opus at high. Compare the catalog with Q41.1901 word by word. Is there a column another
track's free text could enter (Q41.1904)? Do the indexes serve the sorts as rows, nulls included (`explain` with some thousand
rows)? No full `pnpm verify` unless you changed product code.
