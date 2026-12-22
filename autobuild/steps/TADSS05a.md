# TADSS05a · Platform tables: routes and due tenants

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1117, Q41.1106. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117 Q41.1106`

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
- packages/db/test/ads-routes.test.ts, ads-due.test.ts; packages/db/src/ads-lists.ts and its line in src/index.ts
- added lines: packages/server/test/isolation/platform-api.test.ts (the pinned list and a case of its own);
  packages/db/src/{contract,platform-api}.ts, src/schema/platform.ts, test/client-role.extras.json;
  packages/server/test/isolation-inputs/platform-api.ts, isolation/client-functions.test.ts;
  packages/server-admin/src/{procedures/delete.ts,restore/outside.ts} and the delete test; docs/THREAT_MODEL.md: one new row `CF-8
  (TADSS05a)`

## Do not change

- packages/db/test/contract/**.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `platform.ads_routes (platform, kind, external_id)` with `tenant_id`, `account_id`, `claim_id uuid`, `claimed_at`, `held_since`,
  `released_at`, `created_at`; kinds `account`, `page`, `form`, and `hook` for TADI from the start; index on `tenant_id`.
  `platform.ads_due (tenant_id, kind)` with `due_at`, `woken boolean`; kinds `watch`, `figures`, `structure`, `end_days`, and
  `accounts`, `deposits`, `decide`, `plan`, `leads` for TADM, TADP, TADA and TADI (nine kinds, asked by the chain session; a
  DECISIONS line; nothing here uses them). The list is the constant `ADS_DUE_KINDS` in `packages/db/src/ads-lists.ts`, exported from
  the package, and a test compares it with the check in the database; index `(kind, due_at)`.
- **Rights, different from the words of Q41.1117**: `erp_client` has no right on any platform table of the track; `erp_admin` keeps
  its default rights from `0001`, which `tenants.delete` and `pnpm ads:switch` need. Test both.
- **Routes: who holds one, and since when** (TADI Q41.1604, built here from the start; a DECISIONS line). Nobody may ever be given
  the leads of the tenant before it.
  - `ads_route_put(platform, kind, external_id, tenant_id, account_id, claim_id, p_now)` → `new`, `held` or `taken`. It locks the
    tenant's row against its deletion (unknown or closed: `TENANT_NOT_FOUND`), then the route's row; two at once: the lock decides,
    one gets it.
  - Free: `new`, `held_since` = `p_now`. The same tenant: account and claim id replaced, `claimed_at` = `p_now`, `released_at` null,
    **`held_since` unchanged**; `held` when it held the route, `new` when it had given it back and nobody else took it since.
  - Another tenant: `taken` while the route is held and for 2 minutes after its release, nothing written, nothing said about the
    holder; then `new`, `held_since` = `p_now` but never before `released_at`, `created_at` too.
  - `ads_route_remove(platform, kind, external_id, tenant_id, claim_id, p_now)` → boolean: **releases** (`released_at` = `p_now`)
    and never deletes, only while this tenant holds the route under exactly that claim id. The claim id is a `newId()` of the caller
    and stands for account and time of the claim: a `timestamptz` loses its microseconds in JavaScript, so `claimed_at` itself
    cannot be compared.
  - `ads_route_find(platform, kind, external_id, p_now)` answers only a route that is not released. `ads_routes_of(tenant_id)` → its
    routes that are not released: platform, kind, external id, account id, claim id, `claimed_at`, `held_since`.
    `ads_routes_clear(tenant_id, p_now)` deletes that tenant's rows released more than 100 days ago, at most 1,000.
    `ads_route_since` is TADI's.
  - `p_now` of all of them passes the clock check below. A deleted tenant's rows go with it; who takes such a route later begins
    with a new `held_since`.
- Due. `ads_due_put(tenant_id, kind, due_at)`: the wake-up: the earlier of old and new, and `woken = true`. `ads_due_tenants(kind,
  limit, database_id, p_now)`: active tenants of that database (`platform.tenants`) due at `p_now`, limit 1 to 200, `for update skip
  locked`; it moves each 10 minutes ahead and sets `woken = false`. `ads_due_done(tenant_id, kind, next_due_at)`: the end of a run:
  writes the time, also a later one, only while `woken` is false; a wake-up since the claim stays. So a watch every 180 minutes is
  really that. **Put wakes, done moves later**: that is the whole rule, and it stands in the comment of both typed methods for the
  tracks that add kinds. (The review proposed to compare the claimed time; a scheduled job is not told it.)
- **The time** (Q41.1106, for the proofs): `p_now` comes from `adsNow()`; null means the database's time. A value more than 5
  minutes from `clock_timestamp()` is refused (`ADS_CLOCK`) unless `platform.ads_test_clock` has its one row. That table is made
  here, empty, with every right revoked from `erp_client` **and** `erp_admin`: only its owner `erp_migrator` can insert, no code or
  migration does, and the test helper does it only in a scratch database of its own. A setting (`set …`) would not do: any role can
  set one. The check is one helper function in schema `platform` that no app role may call; TADSS05b uses it too.
- The typed methods take the platform as `string` (difference 1 of TADSS07a).
- `ads_due_tenants` answers ids across tenants: it goes into `ACROSS_TENANTS` with a hand-written, rolled-back case in
  `isolation/platform-api.test.ts` (writes only `ads_due`, answers only ids). Passing a tenant id as `kind` would prove nothing.
- `tenants.delete` removes the rows of both; `RESTORE_OUTSIDE` `keep` for both, one reason each.
- `ads-due.test.ts` runs in a scratch database (contract section 4): others would take its rows. The file
  `packages/db/test/dated/scratch.ts` shows how.

## Done when

- both `db:migrate` commands run twice without a change
- `ads-routes.test.ts`: fifty tenants put one route at once and one gets it; two claims of one tenant, the first released with its
  old claim id: the route stays; `held_since` after a second put, after release and put of the same tenant, and after another tenant
  had it between; another tenant 119 and 121 seconds after the release; two tenants racing for one route before, at and after the
  release, 200 rounds, one holder each and no `held_since` before the release; a released route is not found and not listed; cleared
  after 101 days, not after 99; a time far from the real one is refused by each function; the client role is refused on the tables,
  the admin role is not
- `ads-due.test.ts`: fifty callers take each tenant once; two databases; a wake-up before, during and after a run; a next time of
  180 minutes stays; a time 40 days ahead passes with the row of `ads_test_clock` and is refused without it; neither app role can
  insert that row
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts` passes
- `pnpm test packages/server/test/isolation/platform-api.test.ts` passes
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-routes.test.ts packages/db/test/ads-due.test.ts
  packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts
  packages/server-admin/test/restore/outside.test.ts` passes, and so do the other commands of the plan for this step: `pnpm
  db:migrate`, `pnpm test packages/db packages/server-admin/test/export-delete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS05a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Platform switches, exposure, breaker (TADSS05b); the alarm codes (TADSS05d).

## Review

By an agent that did not see the work, on Opus at high effort. Get a route, or leads, that belonged to somebody else. Definer rules
of `docs/HOWTO.md`; every pair of functions at once on two connections; what a caller learns about another tenant. A reviewer does
not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05a | second look at `platform.ads_routes` with `held_since`, `released_at` and the 2 minutes after a release (who holds a route and since when: no tenant gets the leads of the one before), `ads_due`, the clock check, and their definer functions (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05a'` |
```
