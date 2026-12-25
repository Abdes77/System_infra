STATUS: DONE
# TS7B's reviewed head (b0c04a8bf) merged into TS7E

`c49ba4da3` joins main b069e2035 and TS7B b0c04a8bf (base cc4631227). The commits after it are the repairs its tests and its independent review (`TS7E-merge-ts7b.review.md`, PASS on condition of these repairs) asked for. Not pushed. `autobuild/archive/TS7B` is as TS7B left it.

## Conflicts
| File | Resolution |
| --- | --- |
| ARCHITECTURE, DECISIONS, RUNBOOK, KPI_LOG | the added lines of both sides, main's first, compared line by line; the `signup` row of ARCHITECTURE is TS7B's, which names the regions |
| docs/DECISIONS.md, one old record line | TS7B's merge line of `tenancy.md` (acfed144) became a change record, because main's TS9B line names the same parent (as T20B did) |
| autobuild/kpi.json, docs/acceptance/suites.json | main's readings; the entries only TS7B has stay. Git had taken 15 of TS7B's rows and 5 of its KPIs without a conflict: put back to main's |
| tools/accept/suites.json | the suites of both sides, main's limits, then room made (below) |
| tools/contract-frozen.json | `pnpm contract:record`; one merge line for `tenancy.md` |
| packages/db `index.ts`, `client-role.extras.json`; `isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `grants.test.ts`, `tools/dev/lib.mjs`, `tools/checks/index.json` | both sides |
| packages/db `role-safety.ts` | TS7B's split (`role-check.ts`), with main's `JSON_TYPES` there and in `tools/regions/set.mjs` |
| packages/server-admin `app.ts`, `gate.ts` | main's: the streamed export of TS7B's base is gone |
| packages/server-admin `procedures/delete.ts`, `procedures/export.ts`, `export-delete.test.ts` | main's operations (T11F) with TS7B's `CONFLICT` `other_region` before anything is written; the case also asserts that no operation is made |

## Silent joins
1. **Lifecycle operations** (main) run without the procedure that refuses. New `lifecycle/other-region.ts`: both runners end `failed` `other_region`, the hourly automatic deletion makes none, no archive run for a database of another region. Tests: `test/lifecycle/other-region.test.ts`; the alert names the code.
2. **OAuth callback on the app host**: main reads the tenant's connection for a query with `auth_code`; for a tenant of another region that was a 500. Now `code` and a single `auth_code` go on to the tenant's own host. Test in `regions/pool-guard.test.ts`.
3. **Cron job `ads-managers`** is about the platform's apps: `perDeployment` now, so it runs without an active tenant too. Test in `regions/loops.test.ts`.
4. **Finder's catalogue** lies in the EU's bucket only: finding `TS7E-F1`, in `OPENING_WAITS_FOR`, its test and the runbook. Not repaired; North America stays closed.
5. **Tests that count tenant pools** told one by the option `types`, which main now sets on every connection. They go by the file that makes the pool (`madeByTenantPools`); the counts they expect are unchanged.
6. **`auth/instance.ts`**: main did not change it since the base. `sameCodeRefusal` changes only two answered codes of the password reset; a lost connection is thrown before it and stays a 503.
7. **`object-order.test.ts`** (main's, with a fake database) answered a query without `region`; the fake now answers the joined query.

Nothing needed: `totals.*` and `experiments.tenant-tick` (one tenant each, on its own queue), `packages/jobs`, the change feed, the usage sweep, ads pacing and holds (platform rows). No new way to sign in, client pool, sweep or open webhook found.

## Room in the acceptance budget
The joined core list was 12,854 s of 12,600 s. Now 12,539 s (61 s left for `regions-guard`); all suites 15,794 of 16,200 s. Caps, `minPassed` and suites unchanged. Every limit is at least 1.5 times the longest pass, today's or recorded:

| Suite | Limit s | Today s | Longest s |
| --- | --- | --- | --- |
| test:replica | 120 to 52 | 9.7 | 34.5 |
| access-delegation | 110 to 62 | 39.1 | 40.2 |
| workflow-engine | 360 to 340 | 225.3 | 225.3 |
| records:index-plan | 80 to 76 | 50.5 | 50.5 |
| standby | 150 to 120 | 78.9 | 79.8 |
| registry | 60 to 36 | 12 | 24 |
| rehearse:standby | 130 to 112 | 74 | 74 |
| logs:slow | 45 to 30 | 19.1 | 19.1 |
| hosting | 60 to 40 | 19.5 | 26.5 |
| workflow-permissions | 90 to 72 | 35.4 | 46.9 |
| egress:attacks | 40 to 22 | 7.4 | 14.6 |
| billing-stage:matrix | 60 to 48 | 26.2 | 31.9 |
| regions-messages | 20 to 10 | 2.5 | 2.5 |
| portal:matrix | 40 to 35 | 23.1 | 23.1 |
| frozen:reviewed | 15 to 10 | 1.6 | 3.3 |

Measured and left alone: rehearse:restore 42.0, rehearse:recovery 39.8, kpi:fleet 49.2, check:selftest 21.2, blocks:chat 4.9, views-resolve 8.4, script-sandbox:compile 7.7, regions-guard 43.3, regions-signup 23.8 s. `kpi:lifecycle:kl4` measured nothing (it needs the K3 volume, which this machine has not); its row is main's again.

## Commands
| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `db:setup`, `db:migrate` twice | 0 each | 204 files, then 0 |
| `verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | after the repairs; the first `lint` and `check` were red (a constant declared twice in `grants.test.ts`, `frozen`, `json-types`) |
| `region-sweeps.mjs`, `frozen.mjs --reviewed` | 0, 0 | 799 files; 54 files |
| the named tests | 1 | 4,637 passed, 20 failed: points 2, 3, 5 and 7 above and the acceptance budget |
| the files of those failures and their areas, after the repairs | 0 | 1,684 passed |
| `pnpm test:contract` (the whole suite with the contract cases) | **1** | 97,340 passed, 63 skipped, **1 failed** (TS7E-F4, below); 2,755 s |
| `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` | 0 | 1 passed |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 3,868 cases; tables 130, procedures 307, jobs 69, all covered |
| `pnpm kpi:k2 --gate` | 0 | 23,830 of 23,830 |
| full `pnpm verify` on 951adaf91, nothing beside it | 0 | 97,341 passed, 63 skipped, 0 failed; 2,552 s |

## Red or unproven
- **TS7E-F4, main's own**: `logs.test.ts`, "date filters return ...", failed once in `test:contract`, passed twice alone. `packages/db/test/id/id.test.ts` sets the clock to 2103 and `newId()` keeps that time for every later file of the same worker; the missing ids carry exactly that time. No file of it is changed by the merge.
- **TS7E-F3, main's own**: the suite `standby` is red. Its slow test lists the roles by hand and lacks main's `erp_finder_import`. Read from main's files, not run on main. Its row says `fail`.
- `accept/run.mjs --check` exits 1: ten suites of main have no entry in `docs/acceptance/suites.json`, on main neither. The budget part passes.
- `prune-test-tenants.mjs --all` was started with `node` instead of `tsx` and did nothing; only `vacuumdb --full` ran before the full verify.
- Not run: `test:e2e`, `test:a11y`, K3, K4 and the other KPIs, anything against a hosted service.

Deviations: none from the task but the repairs named above.
Skipped: no live check belongs to this merge.

## For an independent reviewer
- `connectors/oauth/callback.ts`, `forwardedCodes`: both names go to the tenant's own host and nowhere else; more than one `auth_code` still sends none. The review read it and did not run it.
- `lifecycle/other-region.ts` and its four callers: is there another way for an operation to start?
- `madeByTenantPools` reads the call stack: would a pool made elsewhere for a tenant database be missed?
- The limits set to about 1.5 times (`standby`, `registry`, `hosting`): they have no spare time beyond the rule.
