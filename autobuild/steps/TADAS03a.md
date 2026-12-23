# TADAS03a · Tables

- Mark: free. Why `pnpm verify` is green without the missing tracks: Tables without a user pass `tenant-tables`, K1 and the
  catalog tests through the entries this step adds; nothing checks for unused tables.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1402`
- Independent of (contract file, section 7): TADAS02a, TADAS02d, TADAS04a, TADAS04b, TADAS04c, TADAS04e.

## Outcome

The planner's runs and what outlives them have protected tenant tables, and the switch for all tenants with the order of
platforms has a platform table that the client role reads through one function and cannot write.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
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
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **`tenant.ads_briefs`**, beside the columns of Q41.1401: `cause_mark uuid` (the entry of `pending` this run took);
  `lease_id uuid` (a worker that lost the lease must not write); `waiting_for text`, `waiting_since`, `wait_until` (null while
  waiting: until somebody wakes it), `woken_by uuid` (the entry that last ended a wait); `deadline_at` (not null); `progress_at`
  (not null: when somebody last worked on the run, set by every writer but the wake); `plan_version int`; `started_at` (not
  null), `ended_at`, `updated_at`. `error` is a code.
- Checks: `status` the closed list; `cause`, `stage`, `waiting_for`, `error` of the shape `^[a-z][a-z0-9_]{0,59}$` and **no
  closed list**: the causes are settled later (Q41.1424); hashes `^[0-9a-f]{64}$`; `work` an object of at most 262,144 bytes as
  text, `brief` an object or null; `asks`, `attempt` >= 0; `ended_at` set exactly when `status` is not `open`; `lease_id` and
  `lease_until` together; `waiting_for` and `waiting_since` together, `wait_until` only with them. Unique `(tenant_id)` where
  open; an index for deleting by `ended_at`.
- **`tenant.ads_planner_state`** as Q41.1401, and `month_done text` (`YYYY-MM` or null: the month whose monthly run was made),
  `looked_at timestamptz` (the last time the job looked at this tenant), `updated_at`. `values` an object of at most 32 KiB,
  `media` an array of at most 20, `pending` of at most 50 (an entry is `{ id, cause, key, at, takeOver, tries }`: the id is its
  mark), `refreshed` an array of at most 32 KiB, `last` an object of at most 256 KiB (`{ made, launched, later, areas }`: what
  the last saved and the last launched version were made from, ideas with their finished texts that did not fit yet, and the
  places the AI quoted, each with the id of its fact); **`claims jsonb`**, an object of at most 256 KiB, default `{}`: every
  text of ours that may still run and the facts its claims rest on (Q41.1433, written by TADAS12c), a column of its own, because
  it outlives a run that did not launch and `last` is written anew by each; `split_open` default false; `version` default 1. The
  shapes inside are the code's, not checks.
- These columns carry what the waiting steps need, so that no second migration follows. Part 39's list (TADA-budget.md) needs
  none. If one is missing after all, it is added to this same file (contract file, section 4).
- No foreign key to a table of another track (`plan_id` is a plain uuid). Both `keep`: what was launched is not rewound by a
  restore.
- **The row factory** of `ads_briefs` in packages/db/test/tenant-rows.ts makes an **ended** run (`status` `done`, `ended_at`
  set, no lease, no wait): suites insert two rows for one tenant, and only one may be open. The one of `ads_planner_state` has
  the tenant id alone.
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
- `pnpm kpi:k1 --gate` and the isolation files the gate names pass; the other tests of packages/db are in your full run
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS03a` passes, last of all your `save TADAS03a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Code that uses the tables (TADAS10a). The closed lists of TADS and TADH (Q41.1403, TADAS01).

## Review

By an agent that did not see the work, on Fable at high effort. Tenant isolation and a definer function. Try each constraint in
`psql` on `erp_test`, in a transaction you roll back; read the function against the rules of docs/HOWTO.md; look for a right too
many on the platform table; is `keep` right for both tables? Never migrate from another checkout (contract file, section 4).

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS03a | second look at the tables `ads_briefs`, `ads_planner_state`, `platform.ads_planner` and its definer function (tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADAS03a'` |
```
