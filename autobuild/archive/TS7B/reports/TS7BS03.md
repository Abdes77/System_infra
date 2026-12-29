STATUS: DONE

# TS7BS03 · The host stage answers only tenants of the deployment's region

Verify: exit 0 in 1316 s

(`pnpm verify`, output in `.tmp/ts7b-verify.log`: 1530 files passed, 26 skipped; 59305 tests passed, 48 skipped. Its typecheck was answered from the turbo cache
of my own run on the same code. A first full run was killed when the machine restarted, before it had a result; this is a new run from the start.)

## Done when

- `pnpm verify` exits 0: `verify: ok in 1314.9 s`, `EXIT 0 in 1316 s`.
- `pnpm test packages/server/test/regions/host-guard.test.ts`: exit 0, 22 passed.
  - With `APP_REGION` unset a `na` and a `ca` tenant answer 404 on `/api/rpc/*`, `/api/auth/*`, a public file, a signed workflow hook and the hand-off redeem (a `support`
    and a `self` token, neither spent), by hostname, preview tenant (query and header) and custom domain; on the portal API (bootstrap and an RPC call) by portal label,
    preview tenant on a label and custom portal name. With `APP_REGION=na` the `eu` tenant is the refused one.
  - The same requests answer for a served tenant (200, 200, 200, 202, 302; portal 200 and 401). Exception: the redeem by preview tenant is asserted only as refused, not as served.
  - Each refused answer equals the one for an unknown host of the same form: status, body and every header but `x-request-id`.
  - Nothing is read or written: `platformApi` and `getTenantDb` are counted, and a refused request calls only the hostname lookup; the tenant's `platform.usage_daily` rows are unchanged.
  - One log line a minute per tenant over all routes, ways and both apps, on a set clock; the whole line is compared.
  - `app.<domain>` and `/api/health` answer in both; the staff workspace's alias is guarded too; the role `admin` is not guarded.
  - Each of the three guard calls removed alone, by hand, and put back: 5, 2 and 5 tests failed.
- `pnpm test packages/server/test/portal/host.test.ts`: exit 0, 9 passed. `pnpm test packages/server/test/request-path packages/server/test/tenant-domain`: exit 0, 262 passed. No frozen file was changed.
- docs/DECISIONS.md: four lines `- TS7BS03: `, the first two for the guard of the role `client` only and for the missing North American portal.

Also run: `packages/server/test/{portal,regions,workspace,front-door}` and `handoff.test.ts`: exit 0, 247 passed.

Flaky: none

Deviations:
- The log uses the existing `createMemoryRateLimiter` (`middleware/route-limiter.ts`) with 1 line, 60 s and 1,000 tenants, not a map of its own. Its window is the minute of the
  clock, so two lines of one tenant can lie less than 60 seconds apart across a minute's end. Past 1,000 tenants in a minute the oldest are forgotten and may be named again.
- `guard.ts` has two exports the brief does not name: `refusedHere(ref)` (role, region and log in one call, used by the three places) and `misroutedLog(now)` (the log on a given clock).
- The tenants of the test come from `crmWorkspace()`, which calls `createTestTenant()` underneath, because the hook needs a published workflow; their region is then set as the brief says.

What this step does not close (ways a hostname becomes a tenant that do not end at the guard):
- `GET /api/signin/options?workspace=<host>` and `tenants.handoff` on `app.<domain>` still read the sign-in policy of a workspace of another region: TS7BS03b.
- The open webhook routes (inbox, schedule, email events) take their tenant from the request's own data, before the host stage: TS7BS12.
- Outside production only, found by reading the code and not tested: a request on the hostname of a foreign tenant with a preview tenant that is served here passes the guard as the
  preview tenant, while the sign-in library resolves the hostname by itself (`tenantOfHost`) and may read the foreign tenant's policy. In production no preview tenant is honoured. The pool guard (TS7BS12) should cover it.

Skipped: none

Reuse (rule 14): platform-specific, nothing searched. Reused: `createMemoryRateLimiter`, `servingRegion`, `appRegion`, `currentDbRole`.

UI deferred: none

For docs: ARCHITECTURE section 4, item 3 (host): after the `active` check `refusedHere(ref)` of `packages/server/src/regions/guard.ts` answers `404 NOT_FOUND` for a tenant whose `servingRegion(region)` is not `appRegion()`, on `hostStage` (hostname, preview tenant, the staff workspace's alias) and `portalHostStage`, for the role `client` only. RUNBOOK "A request reached the wrong region": the line `region.misrouted {"tenantId","tenantRegion","appRegion"}` (`console.warn`, once per clock minute, tenant and process, without the hostname); cause: the hostname is attached to the wrong hosting project, or `APP_REGION` of the project is wrong; the visitor sees the 404 of an unknown host. HOWTO "Add a region": its tenants have no portal until a portal project with that `APP_REGION` exists.
For HUMAN_TODO: none
For THREAT_MODEL: a hostname attached to the wrong region's project: the host stages of the client and the portal API answer as for an unknown host before anything of the tenant is read, no usage is written and a hand-off token is not spent; a fit but wrong `APP_REGION` now makes the project refuse its own tenants, but it would serve the tenants of the region it names if their hostnames reach it; left open until TS7BS03b and TS7BS12: the three points under "What this step does not close".
