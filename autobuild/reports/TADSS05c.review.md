# Review of TADSS05c

Independent review by an agent that did not see the work. Two problems found and repaired, both in the functions of migration 4119. Nothing else in the step had to change.

## Found and repaired

1. **MUST: the 2 minutes and `held_since` hung on the clocks of our servers.** `ads_route_put` and `ads_route_remove` stored and compared `p_now`, which the check lets be 5 minutes off. A release by a server 4 minutes slow was written as 4 minutes old, so another tenant got the route at once. With a slow clock of its own, that tenant's `held_since` lay before the real release, which opens leads of the tenant before. The builder had written this into the threat model as open.
   - Repair: the new helper `platform.ads_route_now` checks `p_now` as before and answers the database's own time; with the row of `ads_test_clock` it answers `p_now`. No app role may execute it (tested for the client role).
   - Tests: attack case A1-22 (nine pairs of clocks, at 0, 119 and 121 s), "the times stored are the database's own", "with the row of the test clock the times are the caller's".
2. **SHOULD: a claim that waited for the deletion of the holder began before that ended.** The time was read before the wait, and with the row gone no `released_at` corrects it. `ads_route_put` now locks the route's row first and reads the time after the wait. Test: attack case A1-23.

Before the repair three of the new or changed tests failed (3 failed, 41 passed); after it 44 of 44 pass.

One test of the builder was replaced: "clocks that differ by minutes never put a release before its claim, nor a hold before the release" expected stored times taken from the callers. The new one asks for more (the real time for both) and keeps the old rule for a database clock that steps back.

This differs from the brief, which says `held_since` = `p_now` and `released_at` = `p_now`. The brief's aim, that nobody gets the leads of the tenant before, wins; line "TADSS05c (review)" in `docs/DECISIONS.md`. The builder's report still says that the 2 minutes hold only while our clocks agree: that is no longer so.

## Judged, no change needed

- **`ALONE_FILES`.** Justified: one case needs fifty real connections and the server has 100. `node-alone` is one of the projects of every `vitest run`, so the file runs in every full run, and also when its folder or path is named. `tools/test/vitest-projects.test.ts` checks that each such file is in exactly that project (passed). No limit, retry or skip was added.
- **Order of the locks in `tenants.delete`.** Tenant, then route, as in `ads_route_put`; `ads_due` is still deleted before the tenant's lock, as 4115 wants. The lock comes only one statement earlier than the deletion of the tenant's row did, before `tenant_restore_runs`, and I found no code that locks a restore run and then the tenant. Load of 20 s on 12 connections, with the same SQL as the deletion (not `deleteTenant` itself), scripts not kept:

  | Load | Deadlocks | Deletions failed at the routes' foreign key | Routes left without a tenant |
  | --- | --- | --- | --- |
  | claims, releases, clearings, deletions (15,981 deletions) | 0 | 0 | 0 |
  | the same with `ads_due_put` | 7 | 0 | 0 |
  | the same with `ads_due_put`, without the new lock | 25 | 29 | 0 |

- **What another tenant can get or learn.** `taken` is the only answer and writes nothing. A refused input shows only the caller's own values. A release needs tenant and claim id. The client role has no right on the table. A tenant learns that somebody holds an id, as the threat model says.
- Definer rules, constraints, `lost`, `kept_closed`, the clearing, `RESTORE_OUTSIDE`, the isolation inputs and the fingerprint: read, right.

## For the orchestrator (not repaired, not of this step)

- **`ads_due` beside a deletion (TADSS05a).** The 7 deadlocks above are of `ads_due`: two deletions of one tenant at once with an `ads_due_put` between them. An `ads_due_put` that commits between the deletion of the `ads_due` rows and the lock also makes the whole deletion fail at `ads_due_tenant_id_fkey` (102 times in that load). A second run of the deletion succeeds. Likely repair: delete the `ads_due` rows once more after the tenant's row is locked.
- **For TADI:** `p_lost` works only while the route is held. A tenant that gave the route back and lost the Page afterwards keeps its old `held_since` when it claims again within 100 days and nobody else took the route. The brief settles it so.

## Run in lane 1

The migration was corrected in place, so the lane's databases were rebuilt with `rebuild.sh`. **Every other local database that has the old 4119 must be rebuilt too.**

- The big command of the brief (`packages/db`, `client-functions`, `export-delete`, `restore/outside`): last run exit 0, 117 files, 3,364 tests. The two runs before were red on one file only: the `afterAll` of `packages/db/test/storage-default.test.ts` ran over its 10 s while other lanes used the machine (all tests passed; known as TADS-F2; the file passes alone, 4 of 4).
- `packages/server/test/advertising`: exit 0, 343 tests.
- `platform-api.test.ts` and `vitest-projects.test.ts`: exit 0, 658 tests.
- `tads-checks.mjs tests` with the three files of the brief: ok, 76 tests. `scope`, `free`, `attacks --step TADSS05c`: ok.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0. The first run failed lint on the format of `routes.json`; repaired.
- `pnpm db:migrate` and `--target test`, each twice: 0 files applied.
- Not run: the full `pnpm verify`, `tads-checks.mjs save` (as ordered) and `pnpm kpi:k1 --gate`.

## Files changed

- packages/db/migrations/platform/4119_ads_routes.sql
- packages/db/src/contract.ts (a comment)
- packages/db/test/ads-routes.test.ts
- packages/server/test/advertising/attacks/routes.json (A1-22, A1-23)
- packages/server/test/isolation/client-functions.test.ts (the helper is refused to the client role)
- docs/DECISIONS.md
- docs/THREAT_MODEL.md
- autobuild/FABLE_OWED.md
- autobuild/reports/TADSS05c.review.md

No frozen contract file was changed, by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Second look: the lock order

After the join with TADSS05b I looked at the later change: `delete.ts`, the comments of 4115, `ads_failure_note` in 4117 and the tests in `export-delete.test.ts`. **No fault found in the change, no code changed.** Judged by reading only: a full verify held the machine, so I ran nothing, and the test results are those of the builder's report.

This section replaces two statements above: that `ads_due` is deleted before the tenant's lock, and the open point "`ads_due` beside a deletion", which is now repaired.

- **The lock stands before every ads delete.** Four platform tables of advertising have a foreign key to `platform.tenants`: `ads_due`, `ads_exposure`, `ads_failures`, `ads_routes`. All four deletes come after `select … for update`. Each delete is a statement of its own in a read committed transaction, so it sees what was committed while the lock was waited for.
- **The reasoning for the other functions is right.**
  - `ads_due_put`, `ads_due_done`, `ads_exposure_put`, `ads_budget_note`: an update of a row that is there leaves `tenant_id` as it is, so PostgreSQL does not check the foreign key and does not want the tenant. A new row waits for the tenant inside its insert; the deletion and its own foreign key check do not see that row and do not wait for it. `ads_exposure_put` holds the row `all` meanwhile, which the deletion never wants.
  - `ads_due_begin`, `ads_route_remove`: want nothing after their one row.
  - `ads_due_tenants`, `ads_routes_clear`: pass locked rows by.
  - `ads_route_put`: takes its own tenant, then the route, and never the tenant that held the route.
  - `ads_breaker_open`: writes only `ads_platforms`.
- **`ads_failure_note`.** While it waits for the tenant it holds only the platform's row. Once it has the tenant it waits for nothing: old rows are passed by if locked, and its insert needs a lock it already has. That covers old failures of another tenant that is being deleted too; the 45 cases do not include this one.
- **The removed handler is unreachable.** The tenant's foreign key is the only one the function can violate. `for key share` is held to the end of the transaction and excludes the deletion of the row, and without the row the function has already answered false.
- **Unknown, closed or deleted tenant: as before.** An unknown platform is still refused first. Then no active row means false. A deletion that commits while the call waits leaves no row, so false; one that is rolled back lets the call go on. A tenant closed at the same moment may still get its failure noted, as before, because closing does not conflict with `for key share`.
- **The 45 cases prove what they say,** each with the real `deleteTenant`: the open call is waited for; the call between lock and deletes ends, and so does the deletion; the call after the deletes leaves nothing. The middle order for a failure older than a day is exactly the circle of TADS-F4. The case of two deletions covers the other one.

Small points, for a later change of these files, not worth a new full run:

1. **The tests can fail by chance, rarely.** `untilOneWaitsFor` and `waitingBehind` want an exact number of waiting backends, but count strangers too. `ads_exposure_put` and `ads_failure_note` lock the rows `all` and `google` of `ads_platforms`, which `packages/server/test/isolation/platform-api.test.ts` and, for `all`, `client-functions.test.ts` also lock in the same database. If one of them waits behind an open case, the count is one too high until the 4 s are over. Not seen, only read. If it shows up: count only the backends of the deletion and of the call, not "at least one".
2. **One call in one transaction.** The order holds only so, as the builder's report says; no product code calls these functions yet. `pnpm ads:switch` (TADSS19b), and any code that changes several of these rows in one transaction, must lock the tenant first.
3. **Older tables, not of this track:** two deletions of one tenant at once can still wait in a circle at a table deleted before the lock (such as `usage_daily`), if a row is written there in between. A second run of the deletion succeeds.

Files changed by this second look: only autobuild/reports/TADSS05c.review.md.

## Orchestrator

The code of the step is the code this review left (lane 1), without a change since; the full verify and K1 ran on it in the main checkout: exit 0, 60,167 tests; 0 leaks in 2,620 cases.
