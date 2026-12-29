STATUS: DONE

# TS7BS12 · The pool guard, and provisioning across regions

New: `packages/db/src/region-scope.ts`; tests `packages/db/test/regions/guard.test.ts`, `packages/server/test/regions/{pool-guard,provision,cross-region-callers}.test.ts` and their helper `packages/server/test/regions/support.ts`.

- Guard: `openTenantPool` and `tenantPool` (`packages/db/src/tenant-db.ts`) judge the region of a database for the role `client` before anything is looked up or opened; `databaseRegion` (`registry.ts`) reads it from the list and remembers it without an expiry. The guard is asked again after a sealed URL was looked up, so work that provisioning left behind opens nothing.
- Answer: `wrongRegionRefusal` (`middleware/hosting.ts`), 404 and one line `region.misrouted`, never reported.
- Provisioning: address on the region's project first, then the workspace inside `withCrossRegion`; `signup.status` asks and finishes a workspace of another region from the control plane.
- A staff signup that no database takes: `tenants.create` removes the signup it made itself on `NO_DATABASE`, so the name is free again. The call still answers 500.

Verify: exit 0 in 1241 s

## Done when

1. `pnpm verify`: one full run in the background, nothing beside it, on the final code: "Test Files 1622 passed | 26 skipped", "Tests 66332 passed | 48 skipped", `verify: ok in 1240.8 s`. A first full run failed with one test, `packages/server/test/isolation/logs.test.ts` "T11A case 7": caused by this step (Deviations 1), corrected, then the whole run again.
2. `pnpm test packages/db/test/regions/guard.test.ts`: exit 0, 20 passed. The mock records every tenant client that is made, so "0 connections" means that no client was made.
3. `pnpm test packages/server/test/regions/pool-guard.test.ts`: exit 0, 7 passed. Also: a list that cannot be read stays 503 and is reported.
4. `pnpm test packages/server/test/regions/provision.test.ts`: exit 0, 9 passed.
5. `pnpm test packages/server/test/isolation/regions.test.ts`: exit 0, 5 passed, 2 of them new.
6. `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts`: exit 0, 133 passed. `cross-region-callers.test.ts` alone: exit 0, 1 passed.
7. `pnpm test packages/db/test/hosting packages/db/test/registry`: exit 0, 173 passed. `packages/db/test/env-urls.test.ts`: 3 passed. `packages/server/test/signup`: 61 passed. `packages/server-admin/test/tenants/region.test.ts`: 9 passed.
8. `pnpm test:contract`: exit 0 in 1070 s, 66332 passed. docs/contracts/tenancy.md §4.1 has the clause, `tools/contract-frozen.json` its hash and docs/DECISIONS.md the CONTRACT line. The other `- TS7BS12: ` lines say where the region is read and what happens when it cannot be.

Also run: typecheck, lint and check alone, exit 0 each. `ERP_TEST_ENV=split` over the changed test folders of db, jobs, server and server-admin: 356 passed. Not run: the slow tests, `kpi:*`.

Flaky: none

## Existing tests that changed

- handoff.test.ts, counts of `getTenantDb` for `signup.status` of another region, before 0 each. All are `provisionState`, asserted inside the scope and to read no policy:
  - "the three places answer" (`na`, `ca`): 1, one answer. The member's hand-off and the sign-in options are counted apart and stay 0.
  - "without `signin.policy`": 1; `tenants.handoff` and the options stay 0.
  - "removed, they stay out" and "without a role, they are handed over" (`na`, `ca`): 2 each, one per question.
  New cases: the founder who was only invited again; a hostname that names no workspace (waiting, 0 reads). The title "without opening its database" became "without reading its policy".
- Moved to `twoRegions()`: host-guard, handoff, hosting, loops, unavailable, region-loops. Fixtures of another region are made in that region's deployment, or inside `withCrossRegion`. Reads that check what a tenant of either region holds use the role `admin`.
- region-loops: a schedule runs per tenant database, so the case runs it on a queue in each of the three databases; it asserts each result and that together they are exactly the served tenants.
- pools, hardening, env-urls: the named edits, and Deviations 2.

Deviations:
1. `packages/server/test/isolation/logs.test.ts` (not under "Owns") called `tenantPool` for `client` with nothing known yet, which the brief makes `UnknownDatabaseError`; it now awaits `openTenantPool`. No assertion changed.
2. pools.test.ts, "drops a pool tenantPool opened from a stale credential": one line more than the brief names, `await listDatabases(...)`, for the same reason. No assertion changed.
3. `packages/db/test/regions/two-regions.ts` got `stubWithHelpers`: the tests' own helpers need the admin's, migrator's and dispatcher's URL of every database. The client's variables are unchanged.
4. The log line of a refused database names the database, not a tenant: the error knows none. `misrouted` takes both forms.
5. An error in a procedure is encoded by oRPC, which leaves the empty `meta` out. The decoded error equals that of an unknown host, the bytes do not. The RPC stage outside a procedure leaves the error to `onError`.
6. In a regional deployment `signup.status` keeps the rule of TS7BS03b for a workspace of another region, as the brief changes the control plane only.

For the reviewer: `assertSafeDbRole` (`role-safety.ts`) opens the client URLs of the environment without the guard; it reads the catalog only, no tenant row, and I left it. A retired database still named in the control plane's environment counts as `eu`, because the list leaves retired rows out.

Skipped: none. Rule 14: no search, nothing generic was written. No screen, so nothing for `autobuild/UI_DEFERRED.md`.

For docs: ARCHITECTURE: `openTenantPool` and `tenantPool` refuse the role `client` a database whose serving region is not `APP_REGION` (`WrongRegionError`); the region comes from `platform_api.databases_list`, remembered without an expiry (`databaseRegion`); `withCrossRegion('provision', fn)` is the one exception, named by `packages/server/src/provision.ts` only; `provision` attaches the address (`attachWorkspaceHost`) before the organization and refuses a regional client process (`not_control_plane`); `signup.status` finishes a workspace of another region from the control plane. HOWTO: a test with tenants of two regions stubs `twoRegions().stubWithHelpers(region)`, makes a tenant with `createTenant(region)` or `createTestTenant({ database: 'na1' })`, and reads across regions as `admin`. RUNBOOK: `region.misrouted {"databaseId","databaseRegion","appRegion"}` means that client code asked for a database of another region; a provider's webhook for a tenant of another region gets 404, so its address must be that of the tenant's region; a North American signup that stays "paid" with `provision: resuming signup <id> failed` in the log points at the hosting project first (`HOSTING_PROJECT_ID_NA`); register a database before the environment of a regional deployment names it.
For HUMAN_TODO: none
For THREAT_MODEL: client code cannot open a pool of another region's database; it fails closed when the region cannot be read. What remains until TS7E: the control plane's client process can reach a regional database inside `withCrossRegion`, which `cross-region-callers.test.ts` keeps to `provision.ts`; and it holds the sealed client credentials of every region.
