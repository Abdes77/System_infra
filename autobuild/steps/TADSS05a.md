# TADSS05a · Platform tables: routes and due tenants

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS02a, TADSS06, TADSS07a, TADSS19a, TADSS25a; never another database step.
- Requirements: Q41.1117. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117`

## Outcome

One advertising account, Page or lead form belongs to at most one tenant, whatever happens at the same moment, and a schedule can
ask which tenants are due. The client role reaches both only through functions.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/HOWTO.md: "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- packages/db/migrations/platform/3722_schedule_hook_routes.sql (the pattern) and `schedule_route_*` in
  packages/db/src/platform-api.ts, src/contract.ts, packages/server/test/isolation-inputs/platform-api.ts and
  packages/server/test/isolation/client-functions.test.ts
- packages/server-admin/src/procedures/delete.ts lines 90 to 155; packages/server-admin/test/export-delete/export-delete.test.ts
  lines 840 to 875

## Owns

- packages/db/migrations/platform/4115_ads_core.sql
- packages/db/test/ads-routes.test.ts
- added lines: packages/db/src/{contract,platform-api}.ts, src/schema/platform.ts, test/client-role.extras.json;
  packages/server/test/isolation-inputs/platform-api.ts, isolation/client-functions.test.ts;
  packages/server-admin/src/{procedures/delete.ts,restore/outside.ts} and the delete test; docs/THREAT_MODEL.md: one new row `CF-8
  (TADSS05a)`

## Do not change

- packages/db/test/contract/**; `ACROSS_TENANTS` of the isolation inputs, unless the suite demands it of `ads_due_tenants`: then
  with its reason in docs/DECISIONS.md.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `platform.ads_routes (platform, kind, external_id)` with `tenant_id`, `account_id`, `created_at`; kinds `account`, `page`, `form`;
  index on `tenant_id`. `platform.ads_due (tenant_id, kind)` with `due_at`; kinds `watch`, `figures`, `structure`, `end_days`; index
  `(kind, due_at)`. No privilege for `erp_client` on either.
- Functions and answers as Q41.1117: `ads_route_put` (locks the tenant's row against its deletion; the same tenant again replaces
  the account id and answers true; another tenant's: false, nothing written, nothing said about the holder; unknown or closed
  tenant: `TENANT_NOT_FOUND`), `ads_route_find`, `ads_route_remove` (only the given tenant's), `ads_due_put` (the earlier of old and
  new `due_at`), `ads_due_tenants(kind, limit)` (limit 1 to 200, `for update skip locked`, moves each 10 minutes ahead, only `due_at
  <= now()`), and one more, `ads_routes_of(tenant_id)` → platform, kind, external id, account id, created at: TADSS20b clears routes
  a crash left without a row.
- The typed methods take the platform as `string` (difference 1 of TADSS07a). `ads_due_tenants` answers tenant ids across tenants:
  it takes no tenant id and gives nothing else.
- `tenants.delete` removes the rows of both; `RESTORE_OUTSIDE` `keep` for both, one reason each.
- Rows of tests have their own external ids and tenants; `ads_due` is shared by test files: count only your own.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-routes.test.ts`: fifty tenants put one route at once and one gets it; put, remove, put by two tenants in a loop leaves one
  holder; the same tenant with a new account id; the client role is refused on the tables; fifty callers of `ads_due_tenants` take
  each tenant once; `due_put` never moves a due time later
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts` passes
- `pnpm kpi:k1 --gate` passes
- attack cases about routes that need only the functions are run (`attackCase`)
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-routes.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/restore/outside.test.ts` passes, and so do the
  other commands of the plan for this step: `pnpm db:migrate`, `pnpm test packages/db packages/server-admin/test/export-delete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Platform switches, exposure, breaker (TADSS05b); the alarm codes (TADSS05d).

## Review

By an agent that did not see the work, on Opus at high effort. Definer rules of `docs/HOWTO.md`; every pair of functions at once on
two connections; what a caller learns about another tenant. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05a | second look at `platform.ads_routes`, `ads_due` and their definer functions (one account, one tenant) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05a'` |
```
