STATUS: DONE
# Merge of TS7A (pull request 143, head 3e2d258f) into TS7B
`84aa571d` merges it; the commit after it holds one new test, one DECISIONS and one FINDINGS line, KPI readings and this report.
TS7A was cut from `main` (4a3dfb7e, the merge base) and holds no TS6A, not an older state of it. So no TS6A text had two versions:
`3000_database_registry.sql` equals `97c0c027`'s byte for byte, and `97c0c027` is an ancestor of the head.

## Conflicts
| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/{ARCHITECTURE,BUILD_REPORT,DECISIONS,KPI_LOG,RUNBOOK,THREAT_MODEL}.md | the added lines of both sides, this branch's first; the security line of BUILD_REPORT written again, unchanged |
| autobuild/kpi.json, docs/acceptance/k3-vs-base.json | the merged head's readings (CHAIN.md rule 5); K1, KSB1 to KSB3 measured again |
| docs/acceptance/suites.json | the merged head's entries (rule 8); `registry` and `hosting` (TS6A's) stay beside `standby` and `rehearse:standby` |
| tools/accept/suites.json | the four suites of both sides |
| packages/api-contract/openapi/v1.json | written by `pnpm api:openapi` |
| packages/api-contract/{src/errors,test/contract.test}.ts, packages/db/test/write-path/exports.test.ts, packages/server/src/index.ts | both sides' names (`TENANT_MOVING` and `SERVICE_UNAVAILABLE`; `isDbUnavailable` and `isRegionalDeployment`) |
| packages/server/src/{middleware/rpc,portal/app,portal/rpc}.ts, packages/server-admin/src/app.ts | both behaviours: `hostingRefusal` first (an answer, not reported), then the report, then `isDbUnavailable`; `await retryAfterOf(response)`, then `withRetryAfter(context, response)`. The first sets the header by the code in the body and leaves `TENANT_MOVING` alone, the second sets it for that code |

`pnpm contract:record` had nothing to record: TS7A changed no frozen file (`test/contract.test.ts` of api-contract is not under `test/contract/`), so there is no `merge of:` line.
autobuild/plan.json, state.json and steps/ are this track's: `git diff 987d5376 -- autobuild/plan.json autobuild/state.json autobuild/steps` is empty.

## Which answer comes first
1. `503 app-region-invalid`: `settingsRefusalStage` reads a setting only, before any database.
2. The host stage. With the platform database away the tenant's region cannot be known: `503 SERVICE_UNAVAILABLE`. With it, a tenant of another region is 404 before anything of the tenant is read.
3. What reads the tenant database: `TENANT_BUSY`, `TENANT_MOVING`, `SERVICE_UNAVAILABLE`.
So a lost tenant database never tells a tenant of another region apart from an unknown host. New test: packages/server/test/regions/unavailable.test.ts (4 cases, client and portal, real refused connections).

## Merged by git and read
packages/db/src/tenant-db.ts (`markInTransaction` stands in TS6A's `transactionOn`; its two retries happen as before: one before `begin`, one on the refusal of `hosting.enter`), dated-parts.ts, migrate.ts, platform-api.ts, testing.ts,
packages/server/src/app.ts, routes/handoff.ts and procedures/signup.ts (`founderAtRedeem` runs inside `afterSpent`, so a connection lost there is a 500: the token is spent), .env.example, package.json.
middleware/host.ts, portal/host.ts, regions/, tools/dev/**, tools/rehearse/proxy.mjs and docs/contracts/** were not changed by TS7A.
tools/standby/tables.mjs reads its list from the database: 172 tables here, with `platform.regions`, `platform.databases`, `platform.database_credentials`, `hosting.settings` and `hosting.tenants`, and `checkPublishable` finds no problem.
`region-sweeps` passes with TS7A's code, so nothing of TS7BS04's kind had to be done.

## Repairs
None: no check or test failed because of the merge.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install` (lockfile unchanged) / `pnpm contract:record` / `pnpm db:setup` / `pnpm db:migrate` | 0 each | 2 / 1 / 1 / 1 |
| `node tools/verify.mjs --only typecheck` / `lint` / `check`, on the merge commit | 0 / 0 / 0 | 46 / 5 / 70 |
| the named tests, with packages/server/test/request-path, packages/server-admin/test/gate, packages/db/test/{hosting,migrate}, tools/{deploy,seed,checks/test}: 138 files, 3231 passed | 0 | 97 |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 23 files, 360 passed | 0 | 68 |
| `pnpm rehearse:standby --gate`: KSB1 0 s, KSB2 1.4 s, KSB3 0.2 s, targets met | 0 | 69 |
| `pnpm kpi:k1 --gate`: 0 leaks, 2542 cases, procedures 226 of 226 | 0 | 184 |
| `pnpm test packages/server/test/regions/unavailable.test.ts`: first run 1 (my fixture named no user), then 4 passed | 0 | 8 |
| full `pnpm verify`, first run: 60,076 tests passed, one file red in its clean-up (below) | 1 | 1210 |
| full `pnpm verify`, second run, same code (one FINDINGS line added), to its end: 60,076 passed, 48 skipped, 0 failed | 0 | 1032 |

The red file, packages/db/test/isolation-probe.test.ts, could not drop its scratch role: "1 object in database erp_rstcap_…_p" (server log), a copy of `erp_test` another test file had just made. It is the race FINDINGS names since 21 December (T06C). The merge changes neither side of it, so it is recorded again (TS7B-F1), not repaired; alone the file passes (10 of 10).
`erp_test` had 334 MB before the first run and 476 MB before the second, so it was not shrunk.

## Seen in passing
- The stage `after` of a switch-over runs `pnpm jobs:rebuild`, which on this track visits the tenants of one region, the one `APP_REGION` of the operator's shell names (unset: `eu`). Both targets of tools/standby/targets.json are `eu`, so it is right today; with TS7BS14's `client-na` or TS7C's registry pairs each region needs its own run.
- `platform.database_credentials` is copied to the standby, and its sealed URLs name the old primaries after a switch. That is TS7C's (design 2.14); today every database comes from the environment.
- TS7BS13 names `assertSafeDbRoleAt` of packages/db/src/role-safety.ts. TS7A's function there is `unsafeRoleReason(sql, role, kind)`; `assertSafeDbRoleAt` is not in the tree and has to come with TS6B, which meets TS7A's rewrite of that file. Still missing, from TS6B: packages/db/src/{registry-write,migrate-targets}.ts, packages/db/src/hosts/, tools/db/create.mjs.
- docs/ARCHITECTURE.md still says `retryAfterOfBusy` in one line; it is `retryAfterOf` since TS7A.

## Not checked
K2 to K7, the browser suites, `pnpm test:split` and `frozen.mjs --reviewed` on the merged code: kpi.json and suites.json hold readings from before this merge.
