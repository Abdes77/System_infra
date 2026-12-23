# TSI1S03 · Platform tables and functions

## Outcome

The platform keeps every automation, its versions, its events, its switches and the totals per tenant and day, and the tenant side reaches them only through three definer functions.
Every later step stands on these tables, and a migration is not edited afterwards.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md sections A and B (they are the specification)
- docs/HOWTO.md: "Add a migration", "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- packages/db/migrations/platform/3722_schedule_hook_routes.sql and 3711_knowledge_playbooks.sql (the model: comments, checks, functions, grants), 1105_service_credits.sql line 49 (narrowing `erp_admin`)
- packages/db/src/contract.ts lines 333 and 590 to 690, packages/db/src/platform-api.ts lines 930 to 1030 (wrappers), packages/db/src/schema/platform.ts lines 555 to 610
- packages/db/test/schedule-routes.test.ts (the model of the test)

## Owns

- packages/db/migrations/platform/: `4400_automations.sql`, `4401_automation_api.sql`
- packages/db/src/: the new members of `contract.ts`, `platform-api.ts`, the exports of `index.ts`, the five tables in `schema/platform.ts`
- packages/db/test/automation-tables.test.ts; three lines in packages/db/test/client-role.extras.json
- packages/server/test/isolation-inputs/platform-api.ts (three entries), packages/server/test/isolation/client-functions.test.ts (`SURFACE`: three names at `CF-8`), docs/THREAT_MODEL.md (row CF-8: the three functions named, in one clause)
- packages/server-admin/src/restore/outside.ts: `platform.automation_totals` and `platform.automation_switches`, treatment `keep`, each with its reason
- packages/server-admin/src/procedures/delete.ts: both tables beside `schedule_hook_routes`, and their case in packages/server-admin/test/export-delete/export-delete.test.ts (model: line 886)

## Do not change

- packages/server/test/automations/** (the recorded requests), packages/automations/**

## Interfaces

- As in the contract. `automation_state` is one SQL statement (`language sql stable`), at most by primary keys and the partial index for `returnedBases` (`(key) where origin = 'code' and (state in ('returned','refused') or set_aside)`).
- `automation_totals_put` is one call, one transaction: lock the tenant's row `for key share` where `status = 'active'`, check the version and the day, read `p_totals` with `jsonb_to_record`, then
  `insert ... on conflict (...) do update ... where excluded.seq >= automation_totals.seq`. `INVALID_TOTALS` joins the codes of `PlatformErrorCode`.
- What `erp_admin` may do is narrowed by `revoke` and column `grant` in 4400 itself, after each table.
- Isolation inputs: the tenant id of `automation_state` and `automation_totals_put` is trusted (the server passes the host's tenant), as in `tenant_runtime` and `schedule_route_claim`; the key is one the entry inserts or a plain unknown key; `automation_content` takes no id of a tenant: see `ACROSS_TENANTS` at the top of that file and follow what `knowledge_playbook_published` does.

## Done when

- `pnpm db:migrate` succeeds twice, and `pnpm exec vitest run packages/db/test/automation-tables.test.ts` passes: every check of A and B refuses a bad row; `erp_admin` gets 42501 for updating `content`, `number`, `origin` or `created_at` of a version, for deleting a version or an automation, for updating or deleting an event; `erp_client` gets 42501 on all five tables for every verb; the functions have the owner, the `search_path` and the grants of the house
- the same file proves the functions: state null, in use with and without a previous one, each of the four switch rows alone, `auto_base_for` of this version, of another one and run out, `returnedBases` for `returned`, `refused` and `set_aside` and not for a staff version; totals: set not added, equal `seq` writes, lower changes nothing, closed and unknown tenant, unknown version, day too old and too late, each malformed total; 20 writers at once with different `seq` leave the highest
- `pnpm test packages/db`, `pnpm exec vitest run packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` pass
- `ERP_TEST_ENV=split pnpm exec vitest run packages/db/test/automation-tables.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

This is the only chance to change the tables. Read them against docs/design/part-44.md lines 459 to 486 and 670 to 693. Ask of each column whether TSI2 to TSI6 can use it as the design says without a changed migration; of each function
what a caller with `erp_client` can learn or write with ids that are not its own; of the grants whether a version's content can be changed by any role of the apps. Add what is missing to 4400 or 4401 (not a new file) and run `pnpm db:setup`,
which makes the local databases anew where an applied file changed (if the migrator refuses the changed file, drop and create the local test databases with the tools of `tools/db`; never touch a hosted one).

## Out of scope

- The tenant table (S04), the code that uses the functions (S05, S06), deleting old totals (S07).
