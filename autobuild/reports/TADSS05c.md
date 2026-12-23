STATUS: DONE

Verify: exit 0 in 1352 s (1569 test files, 60167 tests)

K1 (`pnpm kpi:k1 --gate`, in the main checkout, before the full run): exit 0, 0 leaks, 2620 cases, 0 failed. Everything below ran in lane 1, a worktree with a PostgreSQL of its own.

State of the step: joined with TADSS05b (migration 4117) after the review (`autobuild/reports/TADSS05c.review.md`), then repaired once more. The sections after "Repair after the join" were written for the first build; where the review or the repair changed something, the line says so.

- **The review's repairs:** claims and releases store and compare the database's own time (`platform.ads_route_now`), not the caller's, and a claim reads it after its wait; attack cases A1-22 and A1-23.

Repair after the join:

- **Fault.** `tenants.delete` deleted `ads_due`, `ads_exposure` and `ads_failures` before it locked the tenant's row. A wake-up, an exposure or a failure written in between made the whole deletion fail at its foreign key, and two deletions of one tenant could deadlock.
- **Repair.** `packages/server-admin/src/procedures/delete.ts`: the lock stands before the first of the four deletes, with one comment for all. Nothing else in the file changed.
- **Tests first,** in `export-delete.test.ts`: before the repair 4 cases were red, the three open calls that insert a row (foreign key) and two deletions at once with a wake-up between them (deadlock and foreign key).

Repair of TADS-F4 (the new order opened a narrow deadlock with `ads_failure_note`):

- **Fault.** The function deleted failures older than a day first and took the tenant's row only through the foreign key of its insert; the deletion has the tenant and then wants those failures.
- **Repair,** in `4117_ads_platform_state.sql` itself (contract section 5): the tenant is read `for key share` before the old failures are deleted. Its handler for a foreign key violation is gone, because the lock makes that impossible. An unknown, closed or just deleted tenant answers false as before. The comments on the order of the locks in 4115 and 4117 are corrected. **Every other local database that has the old 4115, 4117 or 4119 must be rebuilt.**
- **Test first.** The table now has 15 calls, each in three orders beside the real `deleteTenant`: open when it comes, asked for between its lock and its deletes, asked for after them (45 cases, 0.1 s each). The deadlock needs the middle order; the two orders asked for were green before too. Before the repair exactly one of the 45 was red: the failure of a tenant with one older than a day, `deadlock detected`. After it all are green.
- **The other functions,** none needed a repair:
  - `ads_due_put`, `ads_due_done`, `ads_exposure_put`, `ads_budget_note`: a row that is there is changed without the tenant, and a new one that waits for the tenant is not seen by the deletion, so nobody waits in a circle (tested, both kinds of row).
  - `ads_due_begin`, `ads_route_remove`: change one row and then want nothing more (tested).
  - `ads_due_tenants`: passes locked rows by and never locks a tenant, so it waits for nobody (not in the table: it would claim tenants of other test files).
  - `ads_routes_clear`: the same, and it deletes only rows it has locked (tested).
  - `ads_route_put`: takes the tenant first, then the route; a route of another tenant that it takes over needs no lock on that tenant (tested here and in `ads-routes.test.ts`).
  - `ads_breaker_open`: writes only `ads_platforms`, which the deletion never touches.
  - `ads_platform_state`, `ads_route_find`, `ads_routes_of`, `ads_checked_now`, `ads_route_now`: only read.
  - This holds for one call in one transaction, as `platformApi()` makes them. Two of these calls in one transaction could wait in a circle again; nothing does that today.
- **Runs after it, on databases rebuilt with `rebuild.sh`, all exit 0:** `packages/server-admin/test/export-delete` 73 tests, `ads-due.test.ts` 32, `ads-platform-state.test.ts` 44, `ads-routes.test.ts` 44, `platform-api`, `client-functions` and `definer-temp-types` together 644, `packages/db/test/security` 88; `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0; `tads-checks` `free`, `scope`, `attacks --step TADSS05c`: ok. `restore/outside.test.ts` (8) and `packages/server/test/advertising` (343) ran after the first repair, not again. Not run, as ordered: the full `pnpm verify` and K1.

Done when:

- **`lost`.** `packages/db/test/ads-routes.test.ts`: the same tenant puts the route again a second and a day after a loss, twice each: `held_since` is the new time each time; without `lost` it is the old one; another tenant gets `taken` in both. The attack case of this step is A1-21, "A Page lost and taken back by the same tenant" (group `routes`, also in the table of `cases.test.ts`).
- **A put beside `tenants.delete`, both orders.** `export-delete.test.ts` with the real `deleteTenant`: an open claim is waited for and its row goes too; a claim during the deletion waits and gets `TENANT_NOT_FOUND`. No row of the deleted tenant in either.
- **Both `db:migrate` commands twice without a change.** `pnpm db:migrate` and `--target test`, each twice: `migrate: ok, 0 file(s) applied` four times.
- **Claims.** Fifty tenants on fifty connections: one `new`, 49 `taken`. A release with the old claim id does nothing. 200 rounds of two tenants around the release (0, 119, 121, 300 s): one holder each, no `held_since` before the release, both tenants win some rounds.
- **`held_since`, 119 and 121 s, find and list, 99 and 101 days; `kept_closed`; a far time refused by each function that takes one (`ADS_CLOCK`); client role refused on the table, admin role not.** All in `ads-routes.test.ts`: `Tests 41 passed (41)` (44 since the review).
- **`pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete packages/server-admin/test/restore/outside.test.ts`**: exit 0 in the last two runs, `Test Files 117 passed`, `Tests 3360 passed` each. It covers `pnpm test packages/db packages/server-admin/test/export-delete`. The red runs before are described below.
- **`tads-checks.mjs tests`** with the three files of the brief: `Tests 73 passed (73)`, `tads-checks tests: ok`.
- **`pnpm test packages/server/test/advertising`** (asked for later): exit 0, `Tests 127 passed (127)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. Afterwards only a comment in `vitest.config.ts` and documents changed; `pnpm check` and biome on that file ran again, exit 0.
- **`tads-checks.mjs free`, `scope`, `attacks --step TADSS05c`, `attacks --complete`**: ok each.
- Besides: `platform-api.test.ts`, `vitest-projects.test.ts`, `count.test.ts`: `Tests 676 passed`; `pnpm kpi:k1 --gate`: 0 leaks in 2603 cases (`autobuild/kpi.json` put back as it was, so that the lanes do not collide in it).
- Twelve faults planted one at a time in the functions (no row lock, no tenant lock, no claim id, no tenant id, no `skip locked` and so on) each turned `ads-routes.test.ts` red. That was before its connections were rearranged (below); the cases are the same.

Red runs on the way:
- Twice the big command failed with 5 s timeouts (8 and 9 tests, in this step's file and in `storage-state`, `export-delete`, `ads-due`, `isolation-probe`). Cause, from the server's log: "remaining connection slots are reserved". My test kept its fifty connections open to the end of the file. Repaired: they close at once and the other cases share five. The next two runs were green, but one had 98 of the 100 connections open, so the file now runs alone at the end (`ALONE_FILES`).
- Once `packages/db/test/contract/sql-isolation.test.ts` ran 11 ms over its 5 s, while my script sampled connections every 50 ms. It passes alone and in the two runs after: TADS-F3 in `autobuild/FINDINGS.md`.

Rule 14: no search made; this is tenant and platform code of our own (routes, definer functions, isolation). Used what exists: the pattern of `3722_schedule_hook_routes.sql`, `ads_checked_now` of 4115, `scratchDatabases`, `deleteTenant`. No package added, nothing copied.

Deviations: outside "Owns", each only what was needed:
- `packages/db/src/ads-lists.ts` and `index.ts` (`ADS_ROUTE_KINDS`), `packages/server/test/isolation/world.ts` (a planted route and the table in the fingerprint, else "nothing of B changed" would not see it), `attacks/routes.json` and `cases.test.ts` (A1-21, asked by the brief), `vitest.config.ts` (`ALONE_FILES`, and its comment names this new reason).
- 4115 (a comment) and 4117 were changed, which the brief forbids: ordered by the coordinator for TADS-F4.
- `tenants.delete` locks the tenant's row before it deletes the routes (since the repair: before all four tables of advertising). Without it a claim that commits in between makes the whole deletion fail at the foreign key.
- `released_at` is the later of the database's time (since the review; before it `p_now`) and the claim it ends.
- `p_keep` with `p_lost`, or a null, is a new code, `INVALID_RELEASE`. `ads_routes_clear` answers how many rows went. `ads_routes_of` takes no time, as the brief gives it.
- The lane's namespace and PostgreSQL were gone after a restart of the machine; I started lane 1 again with `lane-up.sh 1` (its data were kept).

For the reviewer:
- The 2 minutes no longer hang on our servers' clocks: the review repaired it.
- When a tenant is deleted its rows go at once, so another tenant can take such a route without the 2 minutes, with a new `held_since` (as the brief settles it).
- `docs/THREAT_MODEL.md`, row `CF-8 (TADSS05c)`, says what stays open for SQL run as `erp_client`.
- The line for `autobuild/FABLE_OWED.md` is yours.

For bringing it in: TADSS05b also has a case with fifty connections. If its file runs beside others it can meet the same limit; `ALONE_FILES` runs one file after another. The number TADS-F3 may be taken by another lane.

Provides: from `@erp/db`: `ADS_ROUTE_KINDS`, `type AdsRouteKind`, `AdsRoutePut` (`'new' | 'held' | 'taken'`), `AdsRouteTarget` (`{ tenantId, accountId }`), `AdsRoute` (`{ platform, kind, externalId, accountId, claimId, claimedAt, heldSince, keptClosed }`), the error code `INVALID_RELEASE`; on `platformApi()`: `ads_route_put(platform, kind, externalId, tenantId, accountId, claimId, now: string | null): Promise<AdsRoutePut>`, `ads_route_remove(platform, kind, externalId, tenantId, claimId, now, how?: { keep?: boolean; lost?: boolean }): Promise<boolean>`, `ads_route_find(platform, kind, externalId, now): Promise<AdsRouteTarget | null>`, `ads_routes_of(tenantId): Promise<AdsRoute[]>`, `ads_routes_clear(tenantId, now): Promise<number>`
- `platform` is a `string`; times are ISO texts, null for the database's time. Drizzle: `adsRoutes`.
- `ads_routes_clear` deletes at most 1,000 rows a call: call again while it answers 1,000.

Size: about 440 lines of code (250 of them the migration) + about 1,050 of tests.

Skipped: none. No live check and no screen in this step.
