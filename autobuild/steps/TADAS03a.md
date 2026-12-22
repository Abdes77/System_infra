# TADAS03a · Tables

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: Tables without a user pass `tenant-tables`, K1 and the catalog tests through the entries
  this step adds; nothing checks for unused tables.
- Requirements: Q41.1401, Q41.1402. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1402`
- Independent of (may be built beside; contract file, section 7): TADAS02a, TADAS02d, TADAS04a, TADAS04b, TADAS04c, TADAS09a.

## Outcome

The planner's runs and what outlives them have protected tenant tables, and the switch for all tenants with the order of
platforms has a platform table that the client role reads through one function and cannot write.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "How to add a definer function"
- patterns: packages/db/migrations/tenant/3740_integration_oauth.sql; packages/db/migrations/platform/0060_design_settings.sql
  (a table of one row and a function without arguments); the last tables of packages/db/src/schema/{tenant,platform}.ts; the
  last three factories of packages/db/test/tenant-rows.ts; packages/db/test/tenant-tables.test.ts lines 60 to 130;
  packages/db/test/inbox-tables.test.ts lines 1 to 120
- `design_default` in packages/db/src/{contract,platform-api}.ts, packages/server/test/isolation-inputs/platform-api.ts,
  packages/server/test/isolation/client-functions.test.ts; docs/THREAT_MODEL.md, the rows `CF-8`

## Owns

- packages/db/migrations/tenant/4140_ads_briefs.sql, packages/db/migrations/platform/4141_ads_planner.sql
- packages/db/test/ads-briefs-tables.test.ts, packages/db/test/ads-planner-settings.test.ts
- added lines: packages/db/src/{tenant-tables,contract,platform-api}.ts, src/schema/{tenant,platform}.ts, test/tenant-rows.ts,
  test/tenant-tables.test.ts (the counts), test/client-role.extras.json; packages/server/test/isolation-inputs/platform-api.ts,
  packages/server/test/isolation/client-functions.test.ts; docs/THREAT_MODEL.md (one row `CF-8 (TADAS03a)`)

## Do not change

- Any other migration; `packages/db/test/contract/**`.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **`tenant.ads_briefs`**, beside the columns of Q41.1401: `lease_id uuid` (who holds the lease: a worker that lost it must not
  write), `waiting_for text`, `waiting_since`, `wait_until` (a wait uses neither an attempt nor the 48 hours), `deadline_at`
  (not null), `plan_version int`, `started_at` (not null), `ended_at`, `updated_at`. `error` is a code.
- Checks: `status` the closed list; `cause`, `stage`, `waiting_for`, `error` of the shape `^[a-z][a-z0-9_]{0,59}$` and **no
  closed list**: the causes are settled later (Q41.1424); hashes `^[0-9a-f]{64}$`; `work` an object of at most 262,144 bytes as
  text, `brief` an object or null; `asks`, `attempt` >= 0; `ended_at` set exactly when `status` is not `open`; `lease_id` and
  `lease_until` together; `waiting_for` and `waiting_since` together. Unique `(tenant_id)` where open; an index for deleting by
  `ended_at`.
- **`tenant.ads_planner_state`** as Q41.1401: `values`, `last` objects (32 KiB, 256 KiB), `media` an array of at most 20,
  `pending` of at most 50, `refreshed` an array of at most 32 KiB; `split_open` default false; `version` default 1. The column
  stays when part 39's list arrives; if that list needs another one, it is added to this same file (contract file, section 4).
- No foreign key to a table of another track (`plan_id` is a plain uuid). Both `keep`: what was launched is not rewound by a
  restore.
- **`platform.ads_planner`**: the column is `enabled`, not `on` (a reserved word), default true; `platform_order jsonb` null
  means "the order in the code" (so no platform is named here); an object of at most 4,096 bytes otherwise. The migration
  inserts the row `id = 1`. `erp_client` has no right on the table; `erp_admin` keeps its default rights.
- `platform_api.ads_planner_settings()` returns `enabled`, `platform_order`; typed method
  `ads_planner_settings(): Promise<{ on: boolean; platformOrder: JsonObject | null }>`; no row: `on` false. It takes no tenant,
  so its isolation input is `{ args: [] }`.
- The tests that change `platform.ads_planner` roll back (contract file, section 4).

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test` run twice without a change
- `ads-briefs-tables.test.ts`: each check refuses its wrong value (one table-driven row per constraint), a second open run is
  refused, tenant B sees and changes nothing, the defaults
- `ads-planner-settings.test.ts`: `erp_client` reads through the function and is refused every verb on the table; `erp_admin`
  changes it; a changed row is what the function answers
- `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass, and so do the isolation files the gate names
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests packages/db/test/ads-briefs-tables.test.ts
  packages/db/test/ads-planner-settings.test.ts packages/db/test/tenant-tables.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts`,
  `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `node autobuild/steps/tada-checks.mjs free`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS03a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Code that uses the tables (TADAS10a). The closed lists of TADS and TADH (Q41.1403, TADAS01).

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Tenant isolation and a definer function. Try each constraint by hand
in `psql`; read the function against the rules of docs/HOWTO.md; look for a right too many on the platform table; is `keep`
right for both tables? A reviewer does not run the full `pnpm verify`.
