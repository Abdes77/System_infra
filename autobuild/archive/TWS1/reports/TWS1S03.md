STATUS: DONE

Verify: exit 0 in 2351 s

`pnpm verify` ran to its end three times on the same code; no file of the tree changed between the runs or after the third.

- First run (24 December 02:11 to 02:53 UTC): **exit 1**, 1 failed, 76,292 passed. `packages/server/test/isolation/schedule.test.ts`, "TSCH attack 10". The fixture books the first free meeting time; the case then asks for the bookings from now on. The case ran at 02:30:06, so by the code (`upcomingBookings` asks `starts_at >= now`) a booking for 02:30 had begun between the two. That is read from the code and the log's times, not reproduced. The file alone, right after: 12 of 12 passed.
- Second run (02:54 to 03:38 UTC): **exit 1**, 1 failed, 76,292 passed. `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff …": over its 120 s limit, as in TWS1S02. The case deletes every closed test tenant of the local database, and the run before had left about 3,000. The file alone, right after: 41 of 41 passed.
- Before the third run the left-over closed tenants were deleted with the repository's own tool, `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` ("deleted 2891, failed 0, left 0"). It touches the local test database only.
- Third run (03:47 to 04:26 UTC): exit 0, 76,293 passed, 0 failed, 50 skipped. Log: `.tmp/verify-TWS1S03.out`; the two red ones beside it as `.run1.out` and `.run2.out`.

Neither file is on the brief's list of files that go red now and then. No test, limit or check was changed for them.

## Done when

1. `pnpm test packages/server/test/sites/host.test.ts`, `packages/server/test/sites/gate.test.ts` and `packages/server/test/isolation/sites.test.ts`, run together: `Test Files 3 passed (3)`, `Tests 40 passed (40)`; the same with split tenant databases (`ERP_TEST_ENV=split`).
   - host: found, unknown, pending, closed; port, trailing dot, upper case; names of a workspace and a portal, default and own; a removed name after `dropSiteHost`, also with a read under way; random names keep nothing; `isActiveSiteAddress` false for another tenant, a pending name, a closed tenant; every `sitesDomainProblem`, in production and not; the local stack with `sites.localhost`.
   - gate: each "off" in the given order, with what the database was asked up to it; seven "offs" each on until their time minus 1 ms and off at their time; `restricted` with and without a read-only policy; planted pointers of eight kinds are `no_version`, two good ones are open; an own domain without `sites.domains`; a tenant at its cap waits, and is refused with `TenantBusyError` when no place comes free; the feature is asked again at 20 s and not before; a database error at each of the four steps throws and is not kept.
   - isolation: both tenants through one gate; B's ids as a name's site, as the id of a site of A, as pointer, decision, version and approval; `x-tenant` and `__tenant` sent.
2. `pnpm test packages/server/test/portal packages/server/test/billing-stage/state-rules.test.ts packages/server/test/billing-stage/states.test.ts packages/server/test/front-door packages/server/test/network/harden.test.ts`: `Test Files 19 passed (19)`, `Tests 294 passed (294)`, no file of them changed.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
4. `docs/DECISIONS.md` has the four lines of the brief and four more, each beginning `- TWS1S03: `.

Besides the brief:

- `sites-no-member-path` was tried with a file in `src/sites/` that imports `../billing/index.ts`: `check:imports` names it. The file is gone again. A bundle of `src/sites/index.ts` holds no file of `auth/`, `billing/` or `procedures/` and no `better-auth`.
- The code was broken on purpose in 15 ways, one at a time, and restored. 14 were caught (tenant left out of the key, a tie of a withdrawal allowed, no hash compared, a yes of another site, the work limit not set, the read-only policy not opened for `sites.`, the 30 s of others, and so on). One was not: without `a.decision = 'yes'` all tests stay green, because `site_approvals_yes_sha256` allows a hash only on a yes, so the comparison of the hashes already refuses every other decision. The condition stays, as the brief asks for it.

The kept times with the network's 60 s: switch 70, feature, stage and closed tenant 80, pause, stop and version 70, a removed name 90 at most (the host's 30 s are the spec's). For the first three groups the time a read takes comes on top; for the name it is inside the 30 s. So a removed name is at 90 and not under it.

Deviations:

- **`dropSiteHost` forgets every kept website name of the process**, not only the one given. The free address of the same site holds the removed domain as `mainHost` and would send visitors on to it.
- **The host's 30 s run from the question**, not from the answer.
- **Status and version are one statement**, for `open` too, and one kept answer. `open` answers as the brief says; it just does not look at the version part.
- **A name whose site the tenant does not have is `unknown`**; the brief names no answer for it.
- A tenant the platform does not know at all (no runtime row) is `closed`, before the feature is asked. A closed tenant that has the feature is `closed` after it, as ordered.
- Outside "Owns": `packages/server/test/sites/support.ts`, the fixtures all three test files share. `.env.test` was not needed.
- `platform.site_switch` belongs to every tenant and other test files run at the same time, so gate.test.ts never changes it: the answer of `platformApi().site_switch()` is replaced there. The database errors are made in the same wrapper. The real switch is read in every other case.

Skipped: none.

Used: `ttlCache`, `runtimeReaderWith`, `applyTrial`, `applyReadOnly`, `LOCK_EXEMPT_FEATURES` (middleware), `domainOf`, `isHostname`, `refusalApplies`, `tenantDomain`, `appDomain` (domain.ts), `portalDomain`, `platformApi().site_host` and `site_switch` (S01), `setTenantWorkLimit`, `getTenantDb`; the patterns of `portalDomainResolver`, `portalStateStage` and `workspaceResolver` (a drop starts the whole cache afresh). No search for outside code: tenant isolation of the platform (rule 14). No package added, no file copied.

For the chain session:

- **TWS9**: `isActiveSiteAddress(tenantId, hostname)` from `@erp/server/sites`. Its answer may be 30 s old, also for a tenant just closed.
- **TWS11**: `isOwnSite` throws when the database does not answer; do not crawl then. Every name under `SITES_DOMAIN` counts, also one no site has.
- **S04, S05, S07**: `createSiteGate`'s default resolver is the one of the process on the real clock; a test with a false clock passes `siteHostResolver({ now })` as well. `packages/server/test/sites/support.ts` makes sites, versions, decisions, names, features and overdue payments.
- **S04**: call `dropSiteHost` after the removal is written, as `dropPortalDomain`.
- **S08a1**: a `mainHost` may lead for up to 30 s, plus what the network keeps of the redirect, to a domain just removed: keep the 302 short. `TenantBusyError` comes out of the gate as an error; it is not an "off".
- **S08b**: `sitesDomainProblem()` also refuses in test hosting when `VERCEL_ENV=production` and `SITES_DOMAIN` lies under the shared `TENANT_DOMAIN` (`vercel.app`), as `portalDomainProblem` does.
- **All tracks**: "TSCH attack 10" goes red when a run crosses a full or half hour between its fixture and the case. And after each full run about 3,000 test tenants stay behind; the next run closes them, and `prune-test-tenants.test.ts` then may not finish in 120 s. `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, at least five minutes after they were closed, clears them.
