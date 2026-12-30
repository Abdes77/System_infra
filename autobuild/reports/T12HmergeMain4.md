STATUS: DONE

T12H: merge of main 13d894911 (merge base 3e7bada16). Everything is resolved and staged, `MERGE_HEAD` is in place, nothing is committed.

Verify: open, the full verify on this commit decides

## The conflicts (23 files)

| File | Resolution |
|---|---|
| `autobuild/kpi.json` | main's, byte for byte (also where git had joined our readings without a conflict). `docs/acceptance/suites.json` is main's too. Nothing was measured anew. |
| `docs/KPI_LOG.md` | Both sides whole; checked line by line against both parents: nothing lost, nothing twice. |
| `docs/DECISIONS.md` | Both sides whole, checked the same way. Our lines of T12HS04a to T12HS04c stood at the end of the file under the heading of TIMPU2; they have a heading of their own now, after main's lines. One line of ours changed its form (below, contract). New section at the end for this merge. |
| `docs/contracts/tenancy.md` | §4.1: our sentence on the storage state (with `erp_ops`) and main's new sentence on `WrongRegionError`, word by word. Then two things that only both sides together make true, with a change record of their own: which names of the environment count for `commandEnv` in a deployment of another region, and that `admin` and `ops` reach the databases of every region. |
| `tools/contract-frozen.json` | `pnpm contract:record`. |
| `packages/db/src/env.ts` | `commandEnv` counts our two `OPS_*` names and main's names of a regional deployment. `mainOptional` stays with `client` and `dispatch`: `ops`, like `admin`, needs its `main`. |
| `packages/db/src/index.ts`, `test/write-path/exports.test.ts` | Both sides' exports and lists. |
| `packages/db/src/role-safety.ts` | main split the check of one connection into `role-check.ts`. Our whole check of `erp_ops` (`plainRoleProblem`, `roleAdministrators`, `unsafeRoleReason`, `OPS_CHECK`) moved there, with main's `limitMs`; `role-safety.ts` keeps our order of reasons and main's `checkClient`, and exports all names as before. `reach.ts` and `ops-reach.ts` import from `role-check.ts`, else there is a circle (`role-safety` > `region-sweep` > `tenant-db` > `reach`). |
| `packages/db/src/tenant-db.ts` | The header and the imports of both; the code of both was joined by git. |
| `packages/db/src/purge.ts` | main's shape (`tryToEnter`, `tenantIsOpen`, `wasOpen`) on our `reachTransaction`; `keep` is still asked once. |
| `packages/db/src/testing.ts` | main's kept connection; the role: see 4 below. |
| `packages/db/test/migrate/lock-lost.test.ts`, `test/registry/pools.test.ts` | Imports of both. |
| `packages/jobs/src/lane.ts`, `packages/jobs/src/rebuild.ts` | Imports of both; main's `visit` around our opening by the reach and our `topics`. |
| `packages/server-admin/src/lifecycle/delete.ts` | Imports of both; see 1 below. |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` | main has one more rule (`deletion_refunds`): 27 rules, 5 of them with a claim per database, so 22 here (ours said 21, main's 24). |
| `packages/server-admin/test/tenant-domain/{deploy-mode,tenant-domain}.test.ts` | main's undo block and our `COUNTS`. |
| `tools/db/local-env.test.ts` | Imports of both. |
| `tools/dev/stack.mjs` | main's process group; `start` gives the environment without the addresses of `erp_ops`, the two staff processes get them by `extra`, as before. |
| `tools/jobs/rebuild.ts` | main's regions, left-out databases and exit code 75; our `setDbRole`, `tenantRole: 'reach'`, `topics: 'staff'`. |

**Contract lines.** main's own merge line of TWS9F1 names `3c7bd473...` as a parent, and so did ours of the merge before: a hash can be a merge parent once. As TS7B did for the same reason, our older line is a change record now, with its review (`T12HmergeMain2.review.md`); main's line is untouched. New: one merge line (the pure join) and one change record for §4.1. **That record names `autobuild/reports/T12HmergeMain4.review.md`, which does not exist yet:** `frozen.mjs --reviewed` fails until the independent review is written, and the review has to name `docs/contracts/tenancy.md`.

## What only the two sides together broke

1. **The deletion's new questions opened by name.** `openRefundsOf` (`open-refunds.ts:49`), `tenantIsOpen` (through `sealedByDeletion`, `:73`) and the standing of the kept tables (`delete.ts:1438`) named `admin`; they go by the reach now. `openRefundsOf` also turned every error into `refunds_unreadable`, which costs an attempt: a database that is `off` here would have ended the deletion `failed` after five ticks. `TenantReachOffError` goes through now; the tick gives the attempt back and names the database. New case in `ops/left-out.test.ts`: such a deletion keeps its attempts; the host that reaches the database asks as `erp_ops` in state B, the deletion waits for one refund, then ends.
2. **main's wait and our look before `beginRemoval`: they fit.** A refund found in `check` waits before any mark. One found in the closing transaction undoes the closing and takes the mark away; the deletion goes on from `retain`, comes to `objects` and `beginRemoval` anew, and there `stillReached` or `askPosted` opens the database again before the new mark. When a process died between mark and closing, the next slice skips both (`pastLine`); the claim has asked the reach, and an `off` there leaves the mark, as T12HS04a decided.
3. **A list asked as `ops` would have left databases out.** `localDatabaseIds`, `servesDatabase`, `sweepLocalTenants` (`region-sweep.ts`), `localDispatchIds` and `queueDatabases` (`queue.ts`) split by region for every role but `admin`. `isStaffSide` (`admin`, `ops`) now. Nobody asks as `ops` today.
4. **`purgeTenant` of the tests** asked the reach first. That opens pools which stay 20 s, where main's helper keeps one connection for 200 ms on purpose; main's `kept-conn.test.ts` found it. It purges as `erp_admin` and, on 42501, as `erp_ops`, and remembers which. New case for both directions.
5. **Two regions in tests and on the local machine.** `regionVars` knew no `OPS_*`: a test with `twoRegions()` or a process of the target `regions` would have kept the addresses of the run, whose database is called `main` too, and the reach would have opened that one. `OPS_*` are set for `eu` and taken away where inherited; `na1` has a sealed credential of `ops`; the copy's `staff_reach.record` gets its own id (without it `na1` was `off`, "other database"). The two client processes of `pnpm dev:stack --regions` get no address of `erp_ops`.
6. **`pnpm kpi:payments`:** main's new staff process runs the lifecycle tick, and its environment had no `OPS_*` of the measurement's database; it has them now, as the other measurements do.
7. **`platform_api.database_region`** (new on main) is not executable by `erp_ops`, and `registry/grants.test.ts` asked for it. Not granted: §1.7 names the six functions of the role, and only the client's guard and lists ask it. The test names this one exception exactly.
8. **Tests of main that stood on "the deletion names `admin`" or on one dead address:** `refunds.test.ts` (watches the handle the tick opens by the reach), `tools/jobs/test/rebuild.test.ts` (a database that does not answer does not answer `erp_ops` either: both addresses are dead), `logged.test.ts` (the new expressions; `tenantIsOpen` counts as an opener). `template.test.ts`: `role-check.ts` is what `ops-reach.ts` loads; eleven targets with `regions`. No expectation is looser.

## The region and the reach

- **main's region guard** asks the role `client` alone (`tenant-db.ts`, `guardRegion`; design part 31, 2.18: staff code is not guarded). So nothing of it runs where we open as `erp_ops` or by the reach, and that is meant: the staff side of the control plane serves every region. A named `client` is refused also inside `withTickReach`.
- **Our check** runs for every database, whatever its region: `tenantReach` asks the address or the sealed credential, the id the database gives itself, and `erp_ops` itself (`unsafeRoleReason`). main opens for staff through the same `openTenantPool`.
- **Never "none", never silent:** `staffDatabaseIds` lists `na1` also without any credential; the reach then says `off` with `no credential`, every opening throws with the id, and a key that opens nothing is an error, not `off`. `localDatabaseIds` and its like say a line and leave out, but only for client code.
- New file `packages/db/test/regions/reach.test.ts` (6 cases) holds these.

## Openings of a tenant database by staff or background code, new or changed in main

| Place | Runs in | Opens | Covered by |
|---|---|---|---|
| `lifecycle/open-refunds.ts:49`, `:73`; `lifecycle/delete.ts:1119` (`wasOpen`), `:1438` | tick | by the reach | done here |
| `tools/jobs/rebuild.ts` with `--staff` (now over every region) | operator, after a switch | by the reach | done; after a switch T12HS15c |
| `procedures/payments.ts:48` (`payments.refunds.open`), `:90` (`payments.refunds.cancel`, which writes through `payments/cancel-refund.ts:111` and asks Stripe for up to 12 s) | **request** | by name (`staffTenantDb`, `admin`) | **none**; T12HS12's guard would find it |
| `packages/server/src/provision.ts:203`, `:240` in the staff API (`procedures/tenants.ts:379`), now also in another region | **request** | the role of the process, `admin` | T12HS09 (point 5) |
| `tools/kpi/payments-staff.ts`, `payments-closings.mjs` | measurement | tick code, by the reach | done here (6) |

The other new openings of main are the client's own (`packages/server/src`, `packages/jobs/src` as `client`): under main's guard, not touched. The list comes from main's diff by the names of the openers.

**Work in ticks with one claim for all databases:** main adds none on the staff side. The one new rule, `deletion_refunds`, reads the platform only, so one claim is right. The new cursors of main (`billing/advance-job.ts`, `feed/expire-job.ts`, `jobs.serves:<kind>`) are the client's or per region.

## Migrations, tables, numbers

- main adds platform `0646_limits_text`, `3110` to `3114`, `4534_tenant_settles` and tenant `4640_shared_screens`. Our `4534_payment_guards_every_role` is a tenant file: two folders, no collision. Free: platform 1207 to 1211, online 1200, tenant 4535.
- Tenant `4640` (`shared_screens`, `shared_screen_opens`) names no role: the default privileges and the pass give `erp_ops` what `erp_admin` has. No new function body or policy in a tenant database names `erp_admin` without `erp_ops`. `3110` to `3113` and `4534` grant platform functions to `erp_client` and `erp_admin`; the six of `erp_ops` are unchanged.
- New databases of `pnpm db:setup`: `erp_reg_platform`, `erp_reg_eu`, `erp_reg_na` (target `regions`). New variables: `APP_REGION`, `HOSTING_PROJECT_ID_NA`, `HOSTING_PORTAL_PROJECT_ID_NA`, `SHARE_KPI`; none clashes with `OPS_*`.

## What the open briefs need (not changed)

- **T12HS08 (or a step of its own):** two more kinds, `payments.refunds.open` (read) and `payments.refunds.cancel` (write). The cancel asks Stripe for up to 12 s, longer than a request waits for a task; it asks "still closed" right before its change; both write a log row in a closed tenant and answer `deletion_begun` once a deletion closed its database.
- **T12HS09:** `tenants.provision`: the request has a `region` now (it belongs in `input_hash`), stored with `signup_set_region` before `provision`; on `REGION_CLOSED` and `NO_DATABASE` the signup row is removed again (`dropSignup`), the answer `region_closed` stays. `tenants.delete`, `tenants.export` and a restore refuse `other_region` before anything else (platform only). A deletion may now answer that it waits for refunds: queued again an hour later, not a pending task. The line numbers of `procedures/tenants.ts` and `provision.ts` moved.
- **T12HS12:** the guard's list gets `tenantIsOpen`; the case per procedure gets the two of `payments.refunds`.
- **T12HS15:** drop and rebuild the target `regions` as well (`tsx tools/db/regions-target.mjs`); main's new tests that write as `admin` in a tenant database are part of the list it finds by running.
- **T12HS15b:** the check of a connection is in `role-check.ts` now; `ORDER` and `assertSafeDbRole` stay in `role-safety.ts`. `staffDatabaseIds` can name databases of another region: main checks those side by side with a limit of 3 s each (`REGISTRY_CHECK_MS`), a model for "unreachable is unavailable".
- **T12HS15c:** `tools/standby/targets.json` has a third target `client-na` without tenant addresses: it gets no `opsVariables`. `after-switch.mjs`: `staffByHand` names the `ADMIN_*` only and needs the `OPS_*`; exit code 75 (`REGION_LEFT_OUT`) also comes for a database of another region that is `off`, while one of the EU that is `off` still ends the stage.
- **T12HS16a:** a database of another region needs a sealed credential of `ops` at the staff host before `--revoke`; its evidence is asked like that of the others.
- **T12HS16b:** eleven `dbTargets`, not ten. `na1` of the target `regions` is migrated without a target name (`ensureRegionsTarget`), so it does not flip by itself while `main` does.
- **T12HS17, T12HS19:** `docs/RUNBOOK.md`, "Open the North American region", steps 1 and 7, name the credentials `client`, `admin` and `migrator`; the staff side needs `ops` as well. Design part 31, 2.18 says "the staff console reaches every database until T12H": after this track its background work still does, as `erp_ops`.
- **T12HS05, 06, 07a, 07b, 10, 11, 13, 14, 18:** nothing from this merge.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 | 13 databases; 8, 8 and 9 files applied; all in state A |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 each | on the final files (`check`: 255 fixtures) |
| `node tools/checks/frozen.mjs` | 0 | 54 files |
| `vitest run packages/db packages/jobs packages/server/test/isolation packages/server-admin/test/{ops,lifecycle} tools/{standby,db,jobs,dev,checks,test,regions,deploy} tools/kpi/test` | 0 | on the final files: 486 files: 485 passed, 1 skipped; 13585 tests passed, 3 skipped |
| `vitest run packages/server-admin tools/kpi/test tools/tenant-restore tools/isolation packages/api-contract-admin packages/server/test/{regions,online,background,jobs}` | 1 | 319 files: 315 passed, 3 skipped, 1 failed; 5105 tests passed, 8 skipped, 1 failed (below). After it only `tools/kpi/payments.mjs` and its test changed |
| `vitest run packages/server/test/background tools/kpi/test/payments.test.ts` | 0 | 21 files, 227 tests |
| `ERP_SLOW_TESTS=1 vitest run tools/db/test/regions-target.slow.test.ts tools/dev/test/regions-signup.slow.test.ts` | 0 | 2 files, 7 tests |
| `ERP_TEST_ENV=split vitest run packages/db/test/{tenant,lifecycle,regions,ops-role,registry} packages/db/test/kept-conn.test.ts packages/jobs/test` | 0 | 81 files, 1124 tests |
| `pnpm test:contract packages/db/test/contract` | 0 | 7 files, 1551 tests |

**Red once, not repeated:** `packages/server/test/background/totals-plan.test.ts`, "plan-key-back-on" (it takes the last of two audit rows of the same run; the order was the other one). Green alone and green with its whole folder; main's test and code, untouched here.

The first attempt of the three `--only` commands beside each other failed in 1 s: all three found the new `erp_reg_*` databases missing and ran `pnpm db:setup` at once. After one `pnpm db:setup` they run beside each other.

Deviations: `purgeTenant` does not ask the reach (4), and the contract has one sentence more than a pure join. Not in conflict and changed for the reasons above: `ops-reach.ts`, `reach.ts`, `region-sweep.ts`, `queue.ts`, `role-check.ts`, `open-refunds.ts`, `regions-target.mjs`, `regions-stack.mjs`, `kpi/payments.mjs`. Existing code searched (rule 14): nothing, the work is specific to this platform.

Skipped: none with an entry in `docs/HUMAN_TODO.md`.

Not verified: a whole `pnpm verify`; the browser suites and `pnpm dev:stack` itself; the KPI readings (not measured, `kpi:payments` with its staff process not run); the slow tests other than the two named, the standby's among them; the shared databases in state B (`OPS_REACH_GATE=open`): only scratch databases were; `frozen.mjs --reviewed` (needs the commit and the review). `tools/test/count-baseline.json` is main's and does not know this track's new cases; it is compared by hand only. The independent review of this merge is open.
