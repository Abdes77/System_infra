# TS7C: main 20ffb9115 merged into claude/final-build-ts7c-e, the merger's notes

Facts for the independent reviewer. Nothing was pushed, no live service was used, no `ab.mjs` command was run.

- Before: `898ac85fa7`. Merged: `20ffb911521439d5efb350d7bc26b8cfb56ed7bd`, merge base `b97228fce`. Merge commit: `3f5f5046d0` (`git show --remerge-diff 3f5f5046d0`).
- Repairs: `93b26dc004` (gate and replicator), `1c1b09d731` (job queue), `718dcf8e10` (rings, regions after a switch, adapted standby tests), `9059f7f2d3` (two slow tests). The commit of this file holds the readings of the track's own suites.
- The tree of the merge commit alone was not tested. Every run below is on the merge with its repairs.

## Code conflicts: what each side meant, what stands

- `packages/db/src/connection-failure.ts` and its test. Ours: codes of a broken, refused or unreachable connection, exported for the re-read. Main: `NO_ANSWER` and `PLATFORM_TIMEOUT` are "unavailable" too; `markHeldUp`. Both stand.
- `packages/db/src/registry.ts`. Ours: `readCredential`, `rereadCredential`, `forgetCredential(refused)`, an own error for each waiter. Main: a ring per role, `dispatch` read through the process's role, a pending question shared 30 s only, the remembered region. Both; main's loader moved into `readCredential`, so the re-read uses the ring of the role. The early return for `dispatch` in `forgetCredential` and `rereadCredential` is gone: in main that role has a credential.
- `packages/db/src/tenant-db.ts`. Ours: renew a credential after a refusal, a silence or an ended pool. Main: the region guard before and after the wait, `markHeldUp`, the longer end of a pool. In `sealedPool` the guard stands after every `databaseUrl` (the repeated one too) and after the opening, outside the `try`, so its refusal never starts a re-read. `poolAfterFailure` replaces main's `poolAfterAuthFailure`, also in `purge.ts` and `queue-figures.ts`, there with `connect`: their transactions carry no mark of having started.
- `packages/db/src/reporting.ts` and two tests. Ours: the proof belongs to an address, 60 s, position before proof. Main: the copy on a connection of its own, every question with an end, the region guard. Both; `reportingStatement` takes `{ own, from }`. The module mock of `reporting-identity.test.ts` passes both on.
- `packages/db/src/schema/platform.ts`, `.env.example`, `packages/server/src/middleware/rpc.ts` (a comment), `tools/db/prune-test-tenants.mjs` (imports; `inParallel` stays in `lib.mjs`): both sides.
- `packages/jobs/src/rebuild.ts`, `tools/jobs/rebuild.ts`. Ours: `exceptDatabases` (databases a switch lost). Main: one region, `visit`. Both; the lost ones go first.
- `packages/db/test/registry/pools.test.ts`: `rotatedWarmPool(role, reportingFirst)` serves both sides' cases.
- `tools/standby/hosting.mjs`, `targets.mjs` (main moved `checkTargets` there), `targets.json`, `test/hosting.test.ts`. Two meanings of `optional`: with a `project` main's rule (left out while the variable is empty, `notSwitched`), without one ours (job workers, `leftOut`, `--no-workers`); only the driver `manual` may have the second. New: `movesPlatform`; a target with `PLATFORM_DATABASE_URL` alone goes with the platform's pair, whatever `--region` says.
- `tools/standby/roles.mjs`. Ours: `connect.mjs`, `--registry`, logins. Main: `JSON_TYPES` on every connection (now in `connect.mjs`), `regionItems`, `pairItems`. Both; `regionItems` skips optional targets without a project (it would have asked for a variable named `undefined`), and with the registry it reads the platform side that was read.
- `tools/standby/switch.mjs`, `after-switch.mjs`. Main's lines for targets of other regions beside our run over the registry. Without the registry and without a target left, the hosting stages are skipped (main).
- `docs/contracts/tenancy.md` §1.7: both sides' sentences. One new merge line. Our earlier merge line (0120a008) became a change record, same review, because a merge line of main names the same parent (as T09A did). `frozen.mjs --reviewed`: 54 files match and are reviewed.

## Files with no conflict, or changed by one side only

- Changed by both, read: `seal.ts`, `feed-reset.mjs`, `lib.mjs`, `exports.test.ts`, `rebuild.test.ts`, `no-leak.test.ts`, `reporting-identity.test.ts`, `tools/kpi/test/*`, `autobuild/ab.mjs`: right as joined. `ab.mjs` equals main's.
- `packages/db/src/migrate.ts` (the refusal is the first thing the command does), `tools/standby/migrate.mjs`, `tools/checks/ci-workflow.mjs`, `.github/workflows/ci.yml`: equal to main's; job `migrate` runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, and the check requires it. No migration of ours changed; 3105 is alone with its number.
- No path was found that reaches tenant rows without `hosting.enter`, and none of role `client` past the guard. Connections opened in `packages/*/src`: `tenant-db.ts`, `platform-api.ts`, `role-check.ts` and owner code.
- `autobuild/`: plan, state, spec, steps/TS7C* and reports/TS7C* unchanged; archive equals main's. `autobuild/steps/` also holds 50 files of TUI02 and TUI09 that main has there: kept, because taking them out here would delete them in main later.

## Repairs: what the two sides broke together

1. TS6B's gate (`requireSafeRoles`) refused every registry database with a `replicator` credential, so none with a standby could come into service. `REPLICATOR_ROLE` and `withStandby` in `hosts/database-roles.ts`, read by `loginProblem`. Test: `hosts/roles.test.ts` (compared with `ROLE_REQUIREMENTS`; every other role judged as before).
2. The credential of `dispatch` has a ring of its own (TS6BS14d). Our swap opened and sealed every role with `DATABASE_SECRET_KEYS`: it would have refused a database with such a credential. Now by role. Without the ring: `standby:check --registry` and a planned switch name it before anything changes; a disaster deletes that credential and reports the role as missing. Tests: `standby-seal.test.ts`, `registry.test.ts`, `switch-registry.slow.test.ts`.
3. A swap left `platform.database_checks` standing (main: another credential ends the gate), and could move the marks of a removal. Now the check row goes and a `retired` database is refused. Test: `standby-seal.test.ts`.
4. `openQueue` re-read a credential after `28P01` only, and a lane was opened anew for that only. Both know the refused login of a fenced side now; `openQueue` also the silent one, by the rule of the pools. Tests: `dispatch.test.ts` (`dispatch-moved`), `registry-databases.test.ts` (two cases instead of one).
5. `jobs:rebuild` visits one region in main. After a switch of `na` alone it would have run for `eu`. `afterStage` takes the `regions` of the run. Tests: `regions.test.ts`, `switch-registry.slow.test.ts`.
6. Built twice, one left: `CONTROL_PLANE_REGION` and `servingRegion` (main's `regions.ts`), the cleaner of key rings (`ringSecrets` of `secrets.mjs`, with our hexadecimal form and whole entries).

## Tests changed, and why

- Main's: `regions.test.ts`, three `--planned` runs of the committed targets get `--no-workers` (our TS7CS08 asks for the workers). No assertion changed.
- Ours, because of a rule of main: `switch-registry`, `switch-region-lost` and `switch-many` slow tests get the target `admin` (the default after-commands hold `jobs:rebuild --staff`); `switch-registry.slow.test.ts` seals `dispatch` under its own ring, changes the region of `d` past the trigger `databases_region_fixed`, and expects `WrongRegionError` from the process of `eu` before it reads as `na`; `switch-registry.test.ts` expects two after-commands; `targets.test.ts` lists `client-na` and a target's `region`; `registry.test.ts` a pair's `region`; `reportingPool` is awaited in two slow tests; in `fenced.slow.test.ts` the read that outlives its pool runs without a transaction limit, because an ended pool now waits for that limit.
- New: the guard over a renewed credential (`fenced.slow.test.ts`), the project of another region (`switch-registry.test.ts`), and those named under Repairs.

## Runs (one at a time, nothing beside them)

- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` (318 files): exit 0. `ts7c-checks.mjs ready all`: ok. `static`: ok (typecheck, lint, check).
- With `ERP_SLOW_TESTS=1`: `tools/standby/test`, `tools/rehearse/test/standby.test.ts`, `tools/kpi/test/kpi.test.ts`: 38 files, 650 passed.
- With it: `packages/db/test/{registry,hosting,migrate,regions,reporting*,connection*,write-path,purge*}` and `database-standbys.test.ts`: 60 files, 803 passed, 5 failed (`reportingPool`, now awaited); the two files again: 30 tests, 29 passed, 1 failed (the end of a pool); `fenced.slow.test.ts` again: 26 passed.
- With it: `packages/db/test/{hosts,platform}`, `generated/registry.slow.test.ts`: 48 files, 795 passed.
- With it: `packages/jobs/test`, `tools/jobs`, `tools/db`, `tools/checks/test/ci-workflow`, `packages/api-contract/test`: 57 files, 1,142 passed, 1 file and 3 tests skipped (by their own conditions, not looked into).
- `packages/server/test/{request-path,regions}`: 27 files, 344 passed. `packages/server/test/isolation`: 91 files, 5,021 passed. `ERP_CONTRACT=1 packages/db/test/contract`: 7 files, 1,555 passed. `pnpm test:replica`: passed.
- With `ERP_SLOW_TESTS=1`: `packages/server-admin/test/{fleet,tenants,databases,lifecycle}` and four single files, `isolation-probe.test.ts`, `tools/backup`, `packages/server/test/health`: 82 files, 1,106 passed.
- `pnpm accept:run --only registry,hosting,standby,rehearse:standby`: four times pass; KSB1 0 s, KSB2 1.9 s, KSB3 0.2 s. No test was found red that is also red on main.

Not run: the full `pnpm verify`, browser suites, `pnpm test:split`, K1 to K6, anything against Vercel or Neon.

## Open, or unsure

- A running lane whose database does not answer (a lost region, not a fence) keeps its address; the worker has to be started again by hand, as TS7CS08 says for every switch.
- A disaster without `DATABASE_DISPATCH_SECRET_KEYS` deletes the sealed `dispatch` credential of each switched database. It is said in the report at the end, not in the plan.
- After a swap staff cannot open a closed database (`DATABASE_NOT_READY`) until `pnpm db:databases set` ran; the switch does not say so.
- `standby:migrate --all` still refuses a registry database that has a sealed standby and says it has none: the agreed interim, until TS7CS05b.
- `pnpm db:create --remove` does not know a standby that is not retired (TS7CS07 plans the refusal).
- `BACKUP_DATABASES=registry` is main's form; `swap.mjs` cannot read it as a list and then says the variable may name the old side.
- `probeIsolation` has no line for `erp_replicator` and reports it on a server that has it; so on main. A false alarm, not a leak.
- TS6B-F49 in `autobuild/FINDINGS.md` is addressed to this track; nothing was done for it here.

## Names later briefs get wrong

- TS7CS02b seam 1: `registry-write.ts` reseals the two rings in two functions and two transactions on purpose (`resealCredentials`, `resealDispatchCredentials`); `resealStandbyCredentials(sql, rings, 'dispatch')` is the other half here. Seam 2: `openCredential` takes `KeyRings`.
- TS7CS06: the lines stand in `hosts/database-roles.ts`; `REPLICATOR_ROLE` exists apart from `DATABASE_ROLES`, and `mayAlsoBeIn` is `withStandby.memberOf`, read by `loginProblem` only, not yet by `ensureDatabaseRoles`. `NEON_REGIONS` holds `na`.
- TS7CS07: `dispatch` is sealed in `platform.standby_credentials` with both rings (`ringsOf` of `tools/standby/registry.mjs`).
- TS7C-common, 2.3: `servingRegion` and `CONTROL_PLANE_REGION` are those of `packages/db/src/regions.ts`; 2.5: also the lane and `openQueue`.
- TS7CS14: docs/RUNBOOK.md, "After a switch to the standby the sealed `dispatch` and `backup` credentials still name the old address", holds no longer for a pair of the registry.
