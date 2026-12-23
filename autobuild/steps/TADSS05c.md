# TADSS05c · Platform tables: routes

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1117. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117`

## Outcome

One advertising account, Page or lead form belongs to at most one tenant, whatever happens at the same moment, and it is known since
when. The client role reaches the routes only through functions.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/HOWTO.md: "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- packages/db/migrations/platform/3722_schedule_hook_routes.sql (the pattern) and `schedule_route_*` in
  packages/db/src/platform-api.ts, src/contract.ts, packages/server/test/isolation-inputs/platform-api.ts and
  packages/server/test/isolation/client-functions.test.ts
- packages/server-admin/src/procedures/delete.ts lines 90 to 155; packages/server-admin/test/export-delete/export-delete.test.ts
  lines 840 to 875
- packages/db/migrations/platform/4115_ads_core.sql (TADSS05a: the clock check, comments, style), packages/db/test/ads-due.test.ts
- packages/server/test/advertising/attacks/{cases.ts,routes.json}

## Owns

- packages/db/migrations/platform/4119_ads_routes.sql
- packages/db/test/ads-routes.test.ts
- added lines: packages/db/src/{contract,platform-api}.ts, src/schema/platform.ts, test/client-role.extras.json;
  packages/server/test/isolation-inputs/platform-api.ts, isolation/client-functions.test.ts;
  packages/server-admin/src/{procedures/delete.ts,restore/outside.ts} and the delete test; docs/THREAT_MODEL.md: one new row `CF-8
  (TADSS05c)`

## Do not change

- 4115, 4117; packages/db/test/contract/**.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `platform.ads_routes (platform, kind, external_id)` with `tenant_id`, `account_id`, `claim_id uuid`, `claimed_at`, `held_since`,
  `released_at`, `kept_closed` and `lost`, both `boolean not null default false`, `created_at`; kinds `account`, `page`, `form`,
  `hook` for TADI and `target` for TADC (a result target such as a Meta dataset) from the start; `external_id` 1 to 500 characters
  without control characters, `/` allowed (`<account>/<target>`); index on `tenant_id`.
- Rights as in TADSS05a: nothing for `erp_client`, the default ones for `erp_admin`; both tested.
- **Routes: who holds one, and since when** (TADI Q41.1604, built here from the start; a DECISIONS line). Nobody may ever be given
  the leads of the tenant before it.
  - `ads_route_put(platform, kind, external_id, tenant_id, account_id, claim_id, p_now)` → `new`, `held` or `taken`. It locks the
    tenant's row against its deletion (unknown or closed: `TENANT_NOT_FOUND`), then the route's row; two at once: the lock decides,
    one gets it.
  - Free: `new`, `held_since` = `p_now`. The same tenant: account and claim id replaced, `claimed_at` = `p_now`, `released_at` null,
    `kept_closed` false, **`held_since` unchanged** (but see `lost`); `held` when it held the route, `new` when it had given it back
    and nobody else took it since.
  - Another tenant: `taken` while the route is held and for 2 minutes after its release, nothing written, nothing said about the
    holder; then `new`, `held_since` = `p_now` but never before `released_at`, `created_at` too.
  - `ads_route_remove(platform, kind, external_id, tenant_id, claim_id, p_now, p_keep default false, p_lost default false)` →
    boolean: **releases** (`released_at` = `p_now`) and never deletes, only while this tenant holds the route under exactly that
    claim id. The claim id is a `newId()` of the caller and stands for account and time of the claim: a `timestamptz` loses its
    microseconds in JavaScript, so `claimed_at` itself cannot be compared. With `p_keep` true it does not release: it sets
    `kept_closed`, the mark "kept after closing" of a closed managed account. The route stays held, everybody else still gets
    `taken`; `pnpm ads:switch` (TADSS19b) does not count it. A release sets the mark false.
  - **`p_lost`** (TADI): the tenant did not give the route back, it no longer controls the thing. It releases as above and sets
    `lost`. After it the next put, **also by the same tenant**, begins a new hold: `new`, `held_since` = `p_now`, `lost` false: what
    came in between may be somebody else's. `p_keep` and `p_lost` together are refused. Nothing in this track calls it with true.
  - `ads_route_find(platform, kind, external_id, p_now)` answers only a route that is not released. `ads_routes_of(tenant_id)` → its
    routes that are not released: platform, kind, external id, account id, claim id, `claimed_at`, `held_since`, `kept_closed`.
    `ads_routes_clear(tenant_id, p_now)` deletes that tenant's rows released more than 100 days ago, at most 1,000.
    `ads_route_since` is TADI's.
  - `p_now` of all of them passes the clock check of TADSS05a. A deleted tenant's rows go with it; who takes such a route later
    begins with a new `held_since`.
- The typed methods take the platform as `string` (difference 1 of TADSS07a).
- `tenants.delete` removes the rows; `RESTORE_OUTSIDE` `keep` with its reason.
- **Time in the tests**: `now` stays the real one (the functions refuse another); the 2 minutes and the 100 days are tested by
  moving `claimed_at` and `released_at` back as the migrator, or in a scratch database with the row of `ads_test_clock` (contract
  section 4).
- Beside a deletion of the tenant a put waits or fails, and leaves no route of a tenant that is gone (left to this step by
  TADSS02a).
- Constraints as in TADSS05a; `kept_closed` and `released_at` never together, `lost` only with `released_at`: two checks.

## Done when

- `lost`: the same tenant puts the route again a second and a day later: `held_since` is the new time each time; without `lost` it
  is the old one; another tenant waits its 2 minutes in both; a put beside `tenants.delete`, in both orders: no row of the deleted
  tenant; one attack case of your own (contract section 4) in group `routes`: a Page lost and taken back by the same tenant does not
  open the leads from between
- both `db:migrate` commands run twice without a change
- `ads-routes.test.ts`, claims: fifty tenants put one route at once and one gets it; two claims of one tenant, the first released
  with its old claim id: the route stays; two tenants racing for one route before, at and after the release, 200 rounds, one holder
  each and no `held_since` before the release
- `held_since` after a second put, after release and put of the same tenant, and after another tenant had it between; another tenant
  119 and 121 seconds after the release; a released route is not found and not listed; cleared after 101 days, not after 99
- `kept_closed`: set only with the current claim id, another tenant still gets `taken`, a put of the holder clears it
- a time far from the real one is refused by each function; the client role is refused on the table, the admin role is not
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts` passes
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-routes.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/restore/outside.test.ts` passes, and so do the
  other commands of the plan for this step: `pnpm db:migrate`, `pnpm test packages/db packages/server-admin/test/export-delete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS05c` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05c` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The code that claims and gives back (TADSS11a); `ads_route_since` (TADI).

## Review

By an agent that did not see the work, on Opus at high effort. Get a route, or leads, that belonged to somebody else. Definer rules
of `docs/HOWTO.md`; every pair of functions at once on two connections; what a caller learns about another tenant. A reviewer does
not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05c | second look at `platform.ads_routes` with `held_since`, `released_at`, `kept_closed` and the 2 minutes after a release (who holds a route and since when: no tenant gets the leads of the one before), and its definer functions, and `lost` (a new hold after the tenant lost control, also for the same tenant) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05c'` |
```
