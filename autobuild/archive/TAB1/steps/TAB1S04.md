# TAB1S04 · Definer functions for the client role

## Outcome

A tenant's process, which has no right on schema `platform`, can read the open platform tests, note who got which version, keep its index row and ask whether testing is switched off: through four functions in `4303_experiments_functions.sql`, and through nothing else. **The stored row of a unit always wins over a new draw**, also with two processes at once.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "How to add a definer function" whole; "How to change a frozen contract"
- packages/db/migrations/platform/3600_inbox_routes.sql (the shape), 4300_experiments.sql (the tables)
- packages/db/src/contract.ts lines 580 to 680 and packages/db/src/platform-api.ts lines 1 to 60 and the wrappers of `inbox_route_*` and `schedule_route_*`; packages/db/test/schedule-routes.test.ts
- packages/server/test/isolation-inputs/platform-api.ts (the entries of `inbox_route_claim`, `tenant_runtime`, `design_default` and their comments); packages/server/test/isolation/client-functions.test.ts where it names `schedule_route_claim`; packages/server/test/isolation/world.ts where it names `inbox_routes` (planted rows and fingerprint)
- packages/db/test/contract/platform-api.test.ts lines 1 to 60 and 145 to 165

## Owns

- packages/db/migrations/platform/4303_experiments_functions.sql; packages/db/test/experiments-functions.test.ts (new)
- added members in packages/db/src/{contract,platform-api}.ts; added entries in client-role.extras.json, isolation-inputs/platform-api.ts, client-functions.test.ts, world.ts
- packages/db/test/contract/platform-api.test.ts: **only** the four names in the list `FUNCTIONS`; tools/contract-frozen.json by the command; a record line in docs/DECISIONS.md

## Do not change

- docs/contracts/tenancy.md: its section 3 does not list the functions of later tracks (inbox, schedule, OAuth, rates), so it needs no line. Every other frozen file; applied migrations; the stories

## Interfaces

Rights: `revoke … from public`, then `grant execute` by name to `erp_client, erp_admin`. `set search_path = pg_catalog, platform, pg_temp`. No table or column name as an argument, no dynamic SQL, no row of a tenant other than the one named, and none writes a limit, mode, goal or content.

- **`experiments_open()`** `stable`: every platform test in `running`, `waits` or `watching`, by id: `id, kind, subject, state, delivery, watched_by, versions, stages, goals, winner, intake_until, watched_until, limits_rev, waived, rev`. Wrapper: `experiments_open(): Promise<ExperimentRow[]>`, camelCase, times as ISO text in UTC, never a `Date` (the row is shared by callers). `ExperimentRow` is declared in contract.ts; `packages/db` imports no workspace package.
- **`experiment_unit_note(p_test uuid, p_unit text, p_before text, p_version text, p_stage int4, p_share int4, p_user uuid)`** returns `(version, stage, share, counted, seen_at, added bool)` or no row. In this order:
  1. a row for `(p_test, p_unit)`: answered as it is, whatever was drawn, while the test is open; for an `ended`, unknown or `draft` test no row is answered at all;
  2. `p_before` set without `p_user` is refused (`USER_REQUIRED`): silently drawing anew would give a person another version than the one first seen. With both, the row `(p_test, p_before)` is locked (`for update`); **after the lock** `(p_test, p_unit)` is read again and answered when it is there now (a second call of the same person waited here). Else, when the visitor's `user_id` is null, a row for `p_unit` is inserted `on conflict do nothing` with the visitor's version, stage, share, `seen_at`, `goals_done`, `due_at` and `counted`; only when that insert took place the visitor's row gets `user_id = p_user`, `counted = false`, `due_at = null`, so that one person counts once; then the stored row is read and answered. This also works after the last day of intake: the person already had a version. A visitor's row that names a person already is not taken over again: continue with 3;
  3. the test is open for new units: `running` and `now() < intake_until`, or `watching`; else no row. `p_stage` must be a stage of the test and `p_version` a version with exactly `p_share` (more than 0) in it, else `INVALID_DRAW`; `p_unit` 1 to 120 characters, else `INVALID_UNIT`;
  4. insert with `seen_at = now()`, `due_at` = `seen_at` + the smallest `afterHours` of the goals, `on conflict do nothing`; then read and answer the stored row.
  Any two calls at once end with one row per unit, the same answer for the same unit, at most one takeover per visitor, and no unique violation or deadlock: one unit twice; two persons with one visitor; one person twice with one visitor, before and after the last day of intake; one person at once through two visitors, and with and without `p_before`. The clock is the database's here: the signature of the design (7.5) has no time argument.
- **`experiment_index_put(p_tenant uuid, p_test uuid, p_kind text, p_state text, p_outcome text, p_rev int4)`** returns bool: true when written. Inserts, or updates only where the stored `rev` is lower. `TENANT_NOT_FOUND` for an unknown tenant; `TEST_TAKEN` when the test id is in the index under another tenant. **What this guarantees, and no more:** a pair of tenant and test that does not belong together is refused, so one wrong id changes nothing of anybody. A pair that does belong together is trusted, and so is a test id the index does not know, as every function of `platform_api` trusts the server with ids (docs/contracts/tenancy.md section 3): the function cannot look into a tenant. Therefore the index row is a signpost for staff, never the truth about a test; closing (TAB1S08) reads the tenant's own rows. Write this into the function's comment. There is no limit on how far `rev` may jump.
- **`experiment_off(p_kind text, p_tenant uuid)`** returns bool, `stable`: true when `all`, `kind:<p_kind>` or (with `p_tenant` not null) `tenant:<p_tenant>` is off. It says nothing else.

The new codes join `PlatformErrorCode`. In the isolation world A and B each get an index row, and the fingerprint covers `experiment_index` and `experiment_switches`. `experiments_open` is an entry `args: []`; `experiment_unit_note` swaps the unit and user, `experiment_index_put` tenant and test, `experiment_off` the tenant (`trusted: ['tenantId']`: it answers one yes or no).

## Done when

- `pnpm db:migrate` for the three targets; `pnpm test packages/db` passes, with `packages/db/test/security` and test/contract/platform-api.test.ts
- `pnpm test packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts` passes
- `experiments-functions.test.ts` has a case for every sentence above, among them: 20 notes at once of one unit on 20 connections; each pair of calls at once named above; `p_before` without `p_user`; intake that ends; a stage that does not exist; a lower and an equal `rev`; each switch alone and all off; `erp_client` still has no right on any `platform.experiment*` table
- `pnpm contract:record` ran, its printed line is completed and appended at the end of docs/DECISIONS.md: clause "§3, the list of platform functions", reason "tests of everything: the client role reads open tests and notes units", review `autobuild/reports/TAB1S11.review.md` (that step reviews this one); `pnpm check:frozen` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Frozen files changed:` with the full path, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Server code that calls the functions (TAB1S06, TAB1S07); `experiment_policy` and `experiment_touch` (TAB3), `revenue_put` (TAB2).
