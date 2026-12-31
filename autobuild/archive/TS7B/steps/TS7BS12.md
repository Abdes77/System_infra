# TS7BS12 · The pool guard, and provisioning across regions

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS09 and TS7BS10 done. First run
`ls packages/db/src/registry.ts packages/db/src/region-sweep.ts packages/db/test/regions/two-regions.ts packages/db/migrations/platform/3111_provision_tenant_region.sql`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".
**Track TS6B is not in this branch and this step does not wait for it.** Build nothing its plan builds: `packages/db/src/{registry-write,migrate-targets,versions,create}.ts`, `packages/db/src/hosts/**`, `tools/db/{create,versions}.mjs`, `pnpm db:migrate --all`; TS7BS16b joins the two.

## Outcome

Client code cannot open a connection to a database of another region, whatever asks for it; the one exception is provisioning, which creates a North American workspace from the EU until track TS7E (Q31.43 second half, Q31.41, Q31.46; design 2.18). A North American signup now ends in a working workspace: right database, address on the right hosting project.
Guard and exception share one invariant, so they are one step.

## Read

- packages/db/src/tenant-db.ts (`openTenantPool`, `tenantPool`, `databaseIdOf`, `routedTransaction`), packages/db/src/registry.ts (`listDatabases`, `knownDatabaseKind` and its map: the pattern), packages/db/src/regions.ts; callers of a client pool outside a transaction: `expireFeed`, `readFeedHeads` in packages/db/src/change-feed.ts
- packages/server/src/provision.ts (whole), packages/server/src/regions/workspace-host.ts, packages/server/src/procedures/signup.ts (`ready`, and the handler `status` to its end)
- packages/server/src/middleware/hosting.ts, `app.onError` of packages/server/src/app.ts, the interceptor of packages/server/src/middleware/rpc.ts, `onError` of packages/server/src/portal/app.ts and the interceptor of portal/rpc.ts; packages/server/src/regions/guard.ts; docs/DECISIONS.md, the line `- TS7B merge of TS7A (3e2d258f)` (`grep`; the order of these answers)
- packages/db/test/regions/two-regions.ts; packages/db/test/hosting/round-trips.test.ts lines 1 to 60 (a recording mock of `postgres`); docs/contracts/tenancy.md §4.1

## Owns

- packages/db/src/{tenant-db,registry,contract,index}.ts, packages/db/src/region-scope.ts (new), packages/db/test/write-path/exports.test.ts (own lines)
- packages/server/src/provision.ts, packages/server/src/regions/guard.ts, packages/server/src/middleware/hosting.ts, packages/server/src/{app,middleware/rpc,portal/app,portal/rpc}.ts, packages/server/src/procedures/signup.ts (`ready`, `placeOf`, the handler `status`), packages/server/src/auth/handoff.ts (`founderAtRedeem`)
- packages/server-admin/src/procedures/tenants.ts (`tenants.create` only) and packages/server-admin/test/tenants/region.test.ts, for the staff signup
- packages/db/test/regions/guard.test.ts, packages/server/test/regions/pool-guard.test.ts, packages/server/test/regions/provision.test.ts, packages/server/test/regions/cross-region-callers.test.ts (new); packages/server/test/isolation/regions.test.ts (two cases)
- packages/server/test/regions/{host-guard,handoff,hosting,loops,unavailable}.test.ts and packages/jobs/test/region-loops.test.ts: early steps put a `na` tenant into `main`'s database, which this guard refuses under `APP_REGION=na`. Those cases move to `twoRegions()`; no assertion is dropped or loosened
- packages/db/test/registry/pools.test.ts, packages/db/test/registry/hardening.test.ts, packages/db/test/env-urls.test.ts: only the edits named under "Existing tests"
- docs/contracts/tenancy.md §4.1, tools/contract-frozen.json, docs/DECISIONS.md

## Do not change

- packages/*/test/contract/**, packages/db/test/hosting/**, every other file of packages/db/test/registry/**, migrations, `tenants_place`

## Interfaces

- `class WrongRegionError extends Error { code = 'WRONG_REGION'; databaseId; databaseRegion }` in contract.ts; the message names ids and regions only.
- The guard sits where every client pool is opened: `openTenantPool` and the synchronous `tenantPool`, for role `client` only, before a URL is looked up, a credential is opened or a connection is made. `servingRegion(<the database's region>) !== appRegion(env)` throws. An id the environment names is checked too.
  The region of a database never changes (trigger `databases_region_fixed`, TS7BS09; a tenant that moves gets another database id). So every list `listDatabases` reads stores the regions beside the kinds, per platform URL and id, **without an expiry**: once a process has read a database's region, the guard needs no platform call, and a list that cannot be read later stops no tenant of the deployment's own region (today a database the environment names needs no list at all).
  Only an id whose region this process has never read makes it read the list (past the 60 s cache once, if the cached one does not name it): still unnamed is `UnknownDatabaseError` (one exception below); an unreadable list rejects with the list's own scrubbed error, not with "no tenant database … is configured": no connection, nothing remembered, the next call reads again (fail closed). `resetRegistryCaches()` clears the regions too. `tenantPool` with nothing known yet throws `UnknownDatabaseError`; its callers use `openTenantPool`.
- **The upgrade of a running deployment.** Every database that serves a tenant has its row: `platform.tenants.database_id` references `platform.databases (id)`, and `main` is there since 0002 with region `eu`. TS6A registers nothing else by itself and need not. So the guard refuses no running EU tenant. A database that only the environment names, without a row, serves nobody; it is still opened by the feed's expiry and by tools.
  Therefore, in the control plane's deployment only, an id the environment names that a **readable** list does not name counts as `eu` for this call and is not remembered (the next list decides again); so does an environment id while the function `databases_list` does not exist yet (SQLSTATE `42883`, a worker released before the migration). In a regional deployment it is `UnknownDatabaseError`. Ids are compared in lower case, as `tenantUrlOf` does.
- `withCrossRegion<T>(purpose: 'provision', fn: () => Promise<T>): Promise<T>` in region-scope.ts, an `AsyncLocalStorage` scope: inside it, and only there, the guard lets another region pass. It ends with `fn`; work `fn` leaves behind (a timer, a promise not awaited) is refused again. Exported from `@erp/db`.
  Entering it is refused unless the deployment is the control plane's (`appRegion()` is `CONTROL_PLANE_REGION`) or the process role is `admin`.
  `cross-region-callers.test.ts` reads the sources of apps/** and packages/** and fails when `withCrossRegion` is named anywhere but packages/server/src/provision.ts, region-scope.ts, index.ts and tests.
- A `WrongRegionError` that reaches the client API, its RPC stage or the portal API is the same `404 NOT_FOUND` as an unknown host, logged with `misrouted` (TS7BS03), never reported as a failure. It is looked for right after `hostingRefusal` and before the report and `isDbUnavailable`. A list that cannot be read because the platform database is away stays what TS7A made of a lost connection, `503 SERVICE_UNAVAILABLE` (`isDbUnavailable`; the scrubbed error keeps its code). The 404 covers the open webhook routes, whose tenant comes from a provider's id. No new error code in the API contract.
- `provision` refuses at its very start, before anything is written, with a new `ProvisionRefusal` `not_control_plane` in a regional deployment under role `client`: signups and payments belong to the EU until TS7E, and a project set to `na` by mistake must not create tenants.
- `provisionRun`: right after `provision_tenant`, `resolve_host(host)` gives the region; `attachWorkspaceHost(host, region)` comes next, before the organization exists, so a hosting failure leaves the signup "paid" for its owner and `resumeProvision` tries again. Everything after it runs inside `withCrossRegion('provision', …)` when the region is not served here, and without it when it is.
- **A staff signup that no database takes** (autobuild/reports/TS7BS09.review.md, item 2): when the last database of the region closes between the check of `tenants.create` and `provision_tenant`, the call fails with `NO_DATABASE` and the signup stays `paid` and holds its name. Look at what happens to it: if `tenants.create` can remove the signup it made itself, as it already does when the region cannot be stored (TS7BS06), do that for `NO_DATABASE` before a tenant row exists, with a test in packages/server-admin/test/tenants/region.test.ts; otherwise say in the report how staff free the name. A signup a customer paid for is never removed.
- **The founder repair of track T12D is merged** (6c0367db; autobuild/reports/TS7B-merge-T12D.md) and stays whole. The first configuration version is written last, after membership, `admin` role and default entity, and marks a finished provisioning: what this step adds goes before it, and nothing writes it earlier. The address is attached only while the state is `unfinished`, before the workspace is made. A provisioned signup is resumed only while its organization or first configuration is missing, never because the founder is not a member.
- **`signup.status` for a workspace of another region.** Until TS7E the control plane makes that workspace, so it must know whether it is finished; the merge left it out: `ready()` does not ask, so a member founder could be handed over before the configuration exists, and `status` returns `waiting` before `resumeProvision`, so a run that failed after `provision_tenant` is never finished. Now, in the control plane's deployment:
  `provisionState` puts its own read of the tenant's database in `withCrossRegion('provision', …)` when the region is not served here, so that no other file names the scope. `ready()` asks it for every region, after `isMember`; a workspace of another region that is not ready goes through `resumeProvision` like one of this region. While `placeOf` finds no such workspace (`region` null) the answer stays `waiting` and nothing is opened.
  This read is the only one: the policy, the hand-off and `tenants.handoff` and the sign-in options of another region still open nothing. A removed founder gets `paid`, no host and no hand-off, and is not made a member again; a demoted one gets no role back.
- `founderAtRedeem` also asks for membership (`isMember`): a founder who was removed and only invited again comes in as any invited person does (review of TS7BS03b).
- Tests: in provision.test.ts, a finished `na` workspace whose founder is removed: `signup.status` called again past the waiting time leaves them out, and a demoted founder without the role; an `na` workspace without a first configuration: `status` answers `paid` with no hand-off, then finishes it once. In handoff.test.ts, the invited founder.

## Existing tests that change, and nothing else in them

- pools.test.ts: `beforeAll` also inserts `EA`, `EB`, `EC` (region `eu`, `shared`, `local`, `active`). "opens an id of the environment with the platform unreachable": the `EA` half runs as `admin`, with `ADMIN_TENANT_DATABASE_URL_<EA>` and the admin platform URL unreachable; the `SH` half stays as it is (its error is not an `UnknownDatabaseError`). New case: `EA` as `client` with the platform unreachable is refused with 0 connections to it.
- hardening.test.ts, "a pool evicted while its transactions run": `zz` is registered as `eu` before it is opened.
- env-urls.test.ts, "see a change of process.env at the next call": the `ZZ` variable and the pool are those of `admin`; the expected texts stay.
- packages/server/test/regions/handoff.test.ts, the cases of `signup.status` for another region: the count of `getTenantDb` calls was 0 and becomes the exact number the rule above makes (`provisionState` only), each asserted to run inside the scope and none to read the policy; the counts of `tenants.handoff` and of the sign-in options stay 0. Its cases of a removed founder and of one without a role keep every assertion about the answer. Name each changed number and why in the report.
- The others register a fixture or change the role; no assertion is removed or loosened.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS12: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- The contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, then `pnpm contract:record`, then its
  line at the end of docs/DECISIONS.md, form `- CONTRACT <date> | file: … | sha256: … | clause: … | reason: … | review: autobuild/reports/TS7BS12.review.md`. Clause: §4.1, appended: "For the role `client`, a database whose serving region (`platform.regions.serving_region`) is not the deployment's `APP_REGION` is refused with `WrongRegionError` before any connection is opened, except inside `withCrossRegion`, which only provisioning uses (S7)."

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/db/test/regions/guard.test.ts`, with a recording mock of `postgres`: from `eu` a `na` and a `ca` tenant are refused for read, write, feed heads and feed expiry with 0 connections to their databases, and the other way round; `admin` and `migrator` pass; the scope lets through, ends, does not leak into parallel work; an unknown id; the list expired and unreadable: an `eu` transaction still runs, a `na1` one is still refused, an id never seen fails; no list call by the guard over 1,000 transactions after the first; the first list read fails: an environment-named `eu` id is refused with 0 connections, and the same call passes once the list answers, without a restart; the upgrade cases: an environment id without a row opens under `eu`, is refused under `na`, and is judged by its row once it has one; `42883`; upper case
- `pnpm test packages/server/test/regions/pool-guard.test.ts`: 404 and one log line through the API, the RPC stage, the portal and an open webhook route; the error reporter is not called
- `pnpm test packages/server/test/regions/provision.test.ts`: signups for `na` (paid, card-less trial, staff) end in `na1` with configuration, owner role and default entity there and nothing in `main`; the address is on the `na` project of the mock and never on the `eu` one; hosting down, then up: one tenant, finished by `resumeProvision`; an `eu` signup is unchanged and asks the hosting nothing; `APP_REGION=na` as `client`: refused, no row written, `withCrossRegion` throws
- `pnpm test packages/server/test/isolation/regions.test.ts`, two new cases `regions: …`: as `client` in an `eu` process `getTenantDb` of a `na` tenant throws with 0 connections to `na1`, also for a request beside a running provisioning; a `na` signup is provisioned into a database of region `na`, its address is on the `na` project of the mock and never on the `eu` one, and no table of `main` names the tenant
- `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts` passes, the moved cases included; `pnpm test packages/server/test/regions/cross-region-callers.test.ts`; `pnpm test packages/db/test/hosting packages/db/test/registry`, `pnpm test packages/db/test/env-urls.test.ts` and `pnpm test packages/server/test/signup` pass, with only the edits named above
- `pnpm test:contract` exits 0; §4.1 with its record line; docs/DECISIONS.md: where the region is read and what happens when it cannot be

## Out of scope

Lists of databases (TS7BS13); moving provisioning into the region (TS7E). Rule 14: `AsyncLocalStorage` is in Node.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- This is the track's tenant isolation. Look for a client connection that does not pass the guard (`git grep -n "postgres(\|openTenantPool\|tenantPool\|databaseUrl(" packages/db/src`), and a way to stay inside the scope. In the moved cases and in pools, hardening and env-urls.test.ts compare every assertion with the version before. List docs/contracts/tenancy.md by its full path.
