STATUS: DONE

TS7BS05 Hosting projects per region, and the address of a workspace on its project.

Built: `hostingFor(region, project)` and `ProjectHosting` (available, add, check, remove, holds) in
`packages/server/src/adapters/hosting.ts`; `addDomain`, `checkDomain`, `removeDomain` and `hostingAvailable` are
this deployment's region on the same code; every provider request ends after 10 s; the mock keeps names per project
and region. `attachWorkspaceHost(hostname, region)` in `packages/server/src/regions/workspace-host.ts`. Two
variables and a comment in `.env.example`. Tests in `packages/server/test/regions/hosting.test.ts`. No custom-domain
caller changed. Rule 14: nothing searched, the adapter exists (brief).

## Done when

Verify: exit 0 in 1371 s
- `pnpm verify` (`.tmp/ts7b-verify.log`): `Test Files 1534 passed | 26 skipped (1560)`, `Tests 59364 passed | 48 skipped`, `verify: ok in 1371.3 s`, exit 0.
- One run, on the final code: `pnpm test packages/server/test/regions/hosting.test.ts packages/server/test/domains packages/server/test/custom-domains-safety.test.ts packages/server/test/portal/custom-host.test.ts packages/server/test/procedures/portal-domains.test.ts`: `Test Files 9 passed (9)`, `Tests 111 passed (111)`, exit 0. This covers both `pnpm test` items; no existing test file was edited.
- The new file proves: `na` and `ca` on the `na` project and not `eu`; `eu` asks nothing; twice is once; a name held elsewhere is a conflict; with `APP_REGION=na` request, re-check and removal through `custom-domains.ts` use the `na` project; with a stubbed `fetch` the project id in each URL, no fallback for another region, 409 with and without `holds`, timeout with fake timers, the unverified log line, no token in an error.
- docs/DECISIONS.md: four `TS7BS05:` lines, the first two being "custom domains follow the deployment's region" and "no fallback to another region's project".

Deviations:
- Another region in production without `HOSTING_API_TOKEN` is unavailable even with its id set (the brief left it open; the mock would report "attached" falsely).
- The fake-timer test stands in for `AbortSignal.timeout` (Node's own timer is not faked) and checks it is called with 10000.
- `packages/server/src/adapters/index.ts` also exports `hostingFor`, `ProjectHosting`, `HostingProject`, `HostingUnavailableError`. `attachWorkspaceHost` is not exported from the package index; TS7BS12 wires it.
- `HostingUnavailableError` now also carries `region`, and its message names it.

Skipped: none (the brief has no live check; no hosting account is used).

For docs: ARCHITECTURE and HOWTO: `hostingFor(region, project)` in `packages/server/src/adapters/hosting.ts`; project ids `HOSTING_PROJECT_ID_<REGION>` and `HOSTING_PORTAL_PROJECT_ID_<REGION>`, the names without a region for `appRegion()` only; `attachWorkspaceHost` in `packages/server/src/regions/workspace-host.ts` returns `'wildcard'` or `'attached'`. RUNBOOK: log line `regions.host_unverified {"host":"…"}` (the region's project holds the name, DNS or ownership not verified); provider requests end after 10 s with `hosting: the provider did not answer in time`.
For HUMAN_TODO: once North America is open, set `HOSTING_PROJECT_ID_NA` on the EU client project and on the admin project, `HOSTING_API_TOKEN` and `HOSTING_TEAM_ID` on the admin project, `HOSTING_PROJECT_ID` on the North American project to its own id; `HOSTING_PORTAL_PROJECT_ID_NA` wherever a North American portal project is to be named from outside its region (nothing does today). Check that the provider lets one name under `*.<tenant domain>` live on the North American project.
For THREAT_MODEL: a name of one region is never put on or removed from another region's project: no fallback to the ids without a region, unavailable instead; a 409 counts as success only when that project itself holds the name; the token is in no error or log line.
