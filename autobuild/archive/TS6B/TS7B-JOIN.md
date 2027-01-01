# What track TS6B takes over from track TS7B

For the session of TS6B, which did not see TS7B. Decided by chain A on 23 December 2026, 18:20 UTC: **TS7B lands first, TS6B lands second and joins the two.** TS7B's former steps TS7BS16b (the join) and TS7BS11b (Neon's region, known regions only) are this file.
Nothing here is built. Names of TS7B are those of its branch at 8362c8b10, names of TS6B those of its branch at ebf5ea96b; where the merged code differs, the code wins and the report says so. The two original briefs: `git show 8362c8b10:autobuild/steps/TS7BS16b.md`, `…/TS7BS11b.md` (the commit is in `main` with TS7B).
This file stays on `main` until TS6B has joined; TS6B deletes it in its closing commit.

## 1. What TS7B is, in ten lines

- Tenants live in a region. `platform.regions` (migration 3110) holds `eu` (open), `na` (closed), `ca` (closed, served by `na`); `packages/db/src/regions.ts` holds the same in code (`REGIONS`, `appRegion()`, `servingRegion()`).
- A deployment serves one region (`APP_REGION`, empty means `eu`). A North American one names no `TENANT_DATABASE_URL`: it reaches `na1` through the registry and `DATABASE_SECRET_KEYS`.
- `provision_tenant` (3111) gives the tenant the region of its signup; `platform.tenants_place` (3002) finds a database there or raises `NO_DATABASE`. A database's region can never change (trigger `databases_region_fixed`, error `DATABASE_REGION_FIXED`).
- **The guard** (`packages/db/src/tenant-db.ts`, `assertServedRegion`; docs/contracts/tenancy.md §4.1): the role `client` opens no pool to a database of another region (`WrongRegionError`, 0 connections). One exception: `withCrossRegion('provision', fn)` of `packages/db/src/region-scope.ts`.
- **The loops**: client code visits only its region's tenants and databases (`sweepLocalTenants`, `localDatabaseIds`, `localDispatchIds`); `pnpm check` runs `region-sweeps`.
- **Closed**: `pnpm regions:set --id na --open true` refuses on every platform database that is not on this machine while the list `OPENING_WAITS_FOR` in `tools/regions/set.mjs` names anything (`TS6B` and the findings `TS7B-F2`, `TS7B-F3` and `TS7B-F4`).
- Two regions on one machine: `pnpm dev:stack --regions` over the local target `regions` (`tools/db/regions-target.mjs`); in tests `twoRegions()` (`packages/db/test/regions/two-regions.ts`) and `regionScratch()` (`scratch.ts` beside it).

Why North America needs TS6B: without `--all` a release migrates only the databases the job's environment names, so a North American database known to the registry alone would fall behind its code, and nothing would say so (`pnpm db:versions --gate`).

## 2. When and how

- After TS6BS13, **before** TS6B's stop B, so that its Fable review reads the joined code: merge `main` when it holds TS7B, else TS7B's head from the lane (a need in the lane counts as met, COORDINATION.md section 2). This is one more merge than TS6B's notes allow ("only at the head of the lane"): their rule is about staying current, this one is a need.
- Then two steps, **J1** and **J2** below, each `opus` at `high`, each with an independent review by `opus` at `high`: both touch tenant isolation (docs/REQUIREMENTS.md section 12), J1 the guard and the role check, J2 what may enter the registry. Add to TS6B's security review prompt: `packages/db/src/region-scope.ts`, `region-sweep.ts`, `regions.ts`, `tenant-db.ts` (`assertServedRegion`), `role-safety.ts` (`checkClient`), `tools/db/regions-target.mjs`, `tools/regions/set.mjs`, and the question "does a client-role path of a deployed process reach another region's database outside provisioning?".
- `NEON_REGIONS.na` (J2, item 1) needs nothing of TS7B: TS6BS05 is not built yet and may write it at once. The rest needs the merge.
- Gates of both steps, besides their own tests: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` (J1), `node tools/checks/frozen.mjs --reviewed`, the report line `Verify: exit 0`, typecheck, lint, check. No existing assertion is dropped or loosened but where a line below says so.

## 3. Conflicts to expect, file by file

Tried on 23 December: three-way, TS7B with `main` b97228fce against TS6B ebf5ea96b. TS6BS03 to TS6BS13 were not there yet.

| File | What happens | Resolution |
| --- | --- | --- |
| tools/db/databases.mjs | no text conflict: TS7B never changed it | TS6B's. TS7B imports `addDatabase`, `checkCredentialUrl`, `DatabasesError`, `listDatabaseRows`, `setCredential`, `setDatabase` from it (regions-target.mjs): keep them exported there |
| packages/db/src/registry-write.ts | TS6B's own file, no conflict | gets item J2.2 and J2.3 |
| packages/db/src/role-safety.ts | merges by text, look at the meaning | after the merge of `main` the check of one connection (`unsafeReason`, the SQL) is in packages/db/src/role-check.ts, which role-safety.ts exports again (reporting.ts would otherwise load it in a circle): keep that split, and give TS6B's function the same source. Both: TS7B's `checkClient`, `refuse`, the third parameter `limitMs` of `unsafeReason` and `check`; `unsafeReason` stays exported (reporting.ts, track TS9A); TS6B's `assertSafeDbRoleAt` after them, calling the same `check` without a limit |
| .github/workflows/ci.yml | merges by text: TS6B changed job `migrate`, TS7B job `deploy` (its `env` and the last step) | both. If claude/final-build-ci-shards-a has landed, its shape of the test job is `main`'s and stays |
| tools/checks/ci-workflow.mjs | conflict in the header comment, nothing else | both sentences; `checkNorthAmerica(deploy)` (TS7B) and `migrateCommands`, `DATABASE_SECRET_KEYS` (TS6B) stay |
| tools/checks/fixtures/ci-workflow/** | no conflict, but wrong afterwards | item J1.5 |
| tools/checks/test/ci-workflow/ci-workflow.test.ts | merges, or two lists side by side | both sides' cases |
| packages/db/src/index.ts | both added an export block at one place | both blocks: `withCrossRegion`, the region lists and `regions.ts`; `purgeOrder`, `purgeTenantBatch` |
| packages/db/src/schema/platform.ts | both added a table at one place | `regions` and `databaseVersions`, and the imports of both |
| packages/db/test/write-path/exports.test.ts, tools/accept/suites.json | lists | both sides' entries; then the two caps of tools/accept/run.mjs (12,600 s core, 16,200 s all): there was no free room on 23 December, so timeouts far above their measured time come down (CHAIN.md, "Room in the acceptance time budget") |
| docs/contracts/tenancy.md, tools/contract-frozen.json, docs/DECISIONS.md | the text merges, the hash and the record lines conflict | text of both; `pnpm contract:record` while the merge commit is HEAD or open, its `merge of:` line at the end of DECISIONS.md; TS6B's note on T11F's hashes holds as well |
| packages/db/src/{migrate,dated-parts}.ts, packages/server-admin/src/{app,procedures/tenants}.ts, .env.example, package.json, docs/** | merge by text; the documents: added lines of both | read `tenants.create` once: TS7B's region check and the clean-up of its own signup, TS6B's change beside it |
| autobuild/** but archive and specs | TS6B's own run stays | TS7B's run is in autobuild/archive/TS7B/ |

## 4. Step J1: the join (opus, high; reviewed opus, high: isolation)

1. **The local target `regions` goes through the sealed credential** (Q31.42). `prepareTarget` in tools/db/regions-target.mjs migrates `na1` by naming its URL in `MIGRATOR_TENANT_DATABASE_URL_NA1`. Drop that detour: migrate the platform and `main`; register `na1` and store its credentials; `migrate({ env, databaseId: 'na1' })` with an `env` that holds the local key (`registryEnv` carries `DATABASE_SECRET_KEYS`), and **look at `result.failed`**, because it resolves on failure; then `setDatabase` to active and accepting.
   The lock over the whole run, the refusal of `production` and of other targets, and `registerRegionDatabase` as the fixture `twoRegions()` calls it stay.
   *Tests:* tools/db/test/regions-target.slow.test.ts gets a case: `pnpm db:migrate --target regions --all` with `DATABASE_SECRET_KEYS=<LOCAL_DATABASE_SECRET_KEYS>` in the caller's environment exits 0 for `main` and `na1`, `pnpm db:versions --target regions --gate` after it exits 0, and without the key the first one names `na1` and exits 1.
2. **One role check** (Q31.43). `assertSafeDbRole('client')` of a regional deployment (`checkClient`) and `assertSafeDbRoleAt` share `check` in role-safety.ts; no second loop over URLs, no second copy of the SQL. *Tests:* packages/db/test/regions/role-safety.test.ts, packages/db/test/role-safety, packages/db/test/hosts/registry-write.slow.test.ts, all unchanged.
3. **The guard over TS6B's connections** (Q31.43). List every place in what TS6B added under packages/*/src and apps/** that opens a tenant database (`git grep -n "postgres(\|openTenantPool\|tenantPool\|databaseUrl(\|openCredential("`), with its role and why it may reach another region. Owner commands (migrator) and staff code (admin) may; a client-role path in a deployed process may not, but for `withCrossRegion`. `requireSafeRoles` and stage `safe` of `createDatabase` log in as `client` in an owner command, look at the role and read no tenant: allowed, and said so in the list. The list goes into the report; the reviewer looks for a place it lacks.
4. **The lists** (Q31.44). They stay apart, each with one meaning, and none calls another: `localDatabaseIds`, `localDispatchIds` (client code, by region); `servedDatabaseIds` (TS6B, packages/server-admin/src/fleet/databases.ts, staff code, by state, every region: TS7B left that name free for it); `migrationTargets`, `ownerTargets`, `migratorDatabaseIds` (owner code, every region). A comment where `servedDatabaseIds` is defined says that it knows no region, because "served" reads like `servedDatabaseRegions` of regions.ts.
   TS6C is in the tree and joined (the fourth merge of `main` into TS7B, 29 December 2026): its `database_tenants` walks stay, its fallback on `sweep_tenants` goes through `sweepLocalTenants`, and its list of lanes, `queueDatabases` of `@erp/db/queue`, holds the databases of the deployment's region only unless the role is `admin`. `localDispatchIds` names those of the environment alone (the readiness facts).
5. **The CI fixtures** (Q31.47). tools/checks/fixtures/ci-workflow/`deploy-na-before-eu`, `-other-region`, `-rewrite-after-build`, `-without-if`, `-without-rewrite` each hold a whole ci.yml with the old job `migrate`. Give each the merged one (`DATABASE_SECRET_KEYS`, `pnpm standby:migrate --all`, `pnpm db:versions --gate`), so that it fails for its own reason only; no `expect.txt` changes. TS6B's three `migrate-*` fixtures need no North American step (the check lets it be missing). *Tests:* `node tools/checks/ci-workflow.mjs`, `pnpm check:selftest`, `pnpm test tools/checks/test/ci-workflow`.
6. **The isolation suite on the joined code** (Q31.49), repairs included.

*Done when*, besides section 2's gates: `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi --all`; `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`; `pnpm test packages/db/test/regions packages/db/test/registry packages/db/test/hosting`; `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts packages/db/test/migrate tools/db/create.slow.test.ts` (TS6B's own proofs under the guard);
`pnpm test packages/server/test/regions packages/server/test/isolation/regions.test.ts packages/jobs/test/region-loops.test.ts packages/jobs/test/region-databases.test.ts packages/server/test/signup packages/server-admin/test/tenants`; `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts`; `pnpm test tools/standby/test/regions.test.ts tools/standby/test/migrate.test.ts`; `node tools/checks/region-sweeps.mjs`. All exit 0, none with a changed assertion.

## 5. Step J2: databases only in known regions, and Neon's North America (opus, high; reviewed opus, high)

1. **Neon's region** (Q31.42). packages/db/src/hosts/regions.ts: `NEON_REGIONS = { eu: 'aws-eu-central-1', na: 'aws-us-east-1' }` (beside the hosting region `iad1`). `ca` stays refused by `neonRegion`: Canadian data lives at a Canadian host (`--host postgres`). The name is Neon's documented region id and is confirmed at the first real run (docs/HUMAN_TODO.md). *TS6B's text differs:* TS6BS05 says "any other, `ca` included" with `eu` alone, TS6BS10 "at Neon every one but `eu`"; both then mean every one but `eu` and `na`.
2. **`addDatabase` refuses an unknown region** (Q31.42). A region without a row in `platform.regions` is a `DatabasesError` with a fixed sentence that names the known ids and not what was typed; nothing is written. A tenant in such a database would answer 404 everywhere and no loop would visit it. `ca` stays allowed, closed or not: `na` serves it. The rule is in the function, so that `pnpm db:databases add` and stage `registered` of `createDatabase` have it both, and `createDatabase` leaves no trace. No foreign key (rows that tests and the hosted database hold keep theirs).
   On a platform database without the table nothing is refused for this reason: ask `to_regclass('platform.regions')` first. Do not catch SQLSTATE `42P01`: `sql` may be a transaction, which that error would end.
3. **A warning, not a refusal**: when `pnpm db:databases set` leaves a region that is open in `platform.regions` without a database that is `shared`, `active` and accepting, the command still succeeds (a full or faulty database must be closable) and prints one line on stderr with the region and `pnpm regions:set --id <region> --open false`. For `eu`, which cannot be closed, the line says instead that every signup now ends in `NO_DATABASE`. Compare before and after the change, so that a change of something else does not warn. Sign-up stops offering such a region by itself (`regionsOffered`, packages/server/src/regions/offered.ts, log line `regions.no_database`). The staff procedure `databases.update` (TS6BS13) can do the same change: its answer does not change, one DECISIONS line says so.
4. **Existing tests that add a database in a made-up region.** tools/db/databases.test.ts, two cases: "never places a tenant on a preparing database" and "reports DATABASE_IN_USE as a plain sentence" (`z…`, `y…` with hex digits, which `platform.regions` cannot hold: `^[a-z]{2,8}$`). Each takes `z` or `y` and seven random letters and inserts its row into `platform.regions` (serving itself, closed) as the migrator before the `add`; no assertion changes. Rows that tests insert by SQL are not concerned (TS6BS13's). Look for more: `git grep -n "addDatabase(\|createDatabase(\|'--region'" -- packages tools`.
5. **Two low findings of TS7B's second security review**, both about what counts as a known database (autobuild/archive/TS7B/reports/TS7B-security-review-2.md F1 and F2 ; autobuild/FINDINGS.md TS7B-F5 and TS7B-F6, with the repair and the test each needs): a retired database that only a dispatch URL names, and an id that differs from another only in case. The number 3115 is free for the second; look first that no row on the hosted database breaks the rule.
6. **North America is no longer waiting for TS6B**: take `'TS6B'` out of `OPENING_WAITS_FOR` in tools/regions/set.mjs and out of the sentence its case in tools/regions/test/set.test.ts expects. `'TS7B-F2'`, `'TS7B-F3'` and `'TS7B-F4'` stay until those findings are repaired. `'TS6C'` is out already: that track landed first. When nothing is left in the list, the list, the refusal and its cases go.

*Tests:* packages/db/test/regions/add-database.test.ts (new, on `regionScratch()`): `eu`, `na`, `ca` accepted, any other refused with no row left, through `addDatabase` and through `createDatabase` (host `local`; the creation cases in a `*.slow.test.ts`); a platform database without the table; the warning: the last one closed warns, one of two does not, a closed region does not, a changed note does not. packages/db/test/hosts/regions.test.ts: `na` answers `aws-us-east-1`, `ca` is refused.
*Done when*, besides section 2's gates: those files, `pnpm test tools/db/databases.test.ts tools/regions/test/set.test.ts` and `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/db/create.slow.test.ts` pass; the report lists the regions in `platform.databases` and `platform.tenants` of the local `erp_dev`, `erp_test` and `erp_multi_platform` that `platform.regions` does not name, with the test that writes each.

## 6. Documents (TS6BS16, added lines)

- docs/RUNBOOK.md "Open the North American region": TS7B wrote it with a marked gap where the database is made. Fill it with section 8, steps 2 and 4.
- docs/HOWTO.md "Add a region": the entry in `NEON_REGIONS`. "Register a database and its credentials": `--region` must be a row of `platform.regions`.
- docs/HUMAN_TODO.md: confirm Neon's id `aws-us-east-1` at the first `pnpm db:create --region na --host neon`.

## 7. Rules of TS7B that TS6B's new code must follow

- **Loops.** Code under apps/client, apps/worker, packages/server and packages/jobs never names `sweep_tenants`, `billing_notices_claim`, `tenantDatabaseIds`, `configuredDatabaseIds` or `dispatchDatabaseIds`: `node tools/checks/region-sweeps.mjs` fails, on an alias or a string as well. Staff and owner code are free. TS6B's search for lists at closing (its notes, item 4) will find TS7B's: they are owned as in J1.4.
- **The guard.** A deployed process reaches a tenant database as `client` through `getTenantDb` or `openTenantPool` only, never with `postgres(url)` on a client credential. The synchronous `tenantPool` for `client` throws `UnknownDatabaseError` until the region is known: `await openTenantPool(…)` or `await listDatabases(…)` first (TS7B had to do that in two tests). A database the registry holds in region `na` or `ca` is refused to `client` in every ordinary test, whose deployment is `eu`; read it as `admin`, or stub `twoRegions().stub('na')`.
- **`withCrossRegion`** is named in packages/server/src/provision.ts only: packages/server/test/regions/cross-region-callers.test.ts reads the sources. `pnpm db:create` needs it nowhere.
- **A new open webhook route** (any open route that is not a GET) needs its signed delivery in `DELIVERIES` of packages/server/test/isolation/regions.test.ts (docs/HOWTO.md, "Add an open webhook route").
- **The region of a tenant** comes from its signup: a migration that replaces `platform_api.provision_tenant` starts from the body of 3111. Platform numbers 3110 to 3119 are TS7B's.
- The slow tests of the target `regions` hold a lock (tools/db/test/regions-lock.ts); a new test on `erp_reg_*` takes it too.

## 8. When North America may be opened, by whom, with what

By the operator, on the owner's word, when the first North American customer signs (decision D9). Not before **all** of this holds; until then `pnpm regions:set --id na --open true` refuses on a hosted platform database:

1. TS6B has joined (releases migrate and check every registered database) **and** TS6C is in use (jobs, staff jobs and the nightly copy reach a database only the registry knows). With a standby configured (`STANDBY_URLS`) also TS7C: `pnpm db:create` refuses, and a release would stop at a database without a standby of its own. Also findings TS7B-F2 (Meta's webhook knows one address per app, so a tenant in `na` would receive no messages) and TS7B-F3 (the hourly generated-migrations run reaches only the databases its environment names; TS6BS09b may close it: then take the name out) of autobuild/FINDINGS.md are repaired, and TS7B-F4: `tenants.delete` and `tenants.export` refuse a tenant of another region than the control plane's, because the staff server knows the EU's files bucket only and nothing takes a workspace's address off its region's hosting project. Before North America opens the staff server gets the object store of the tenant's serving region, deletion removes that store's objects and the address (`hostingFor(<serving region>).remove`), a name that a closed or deleted North American workspace left on its project cannot block a new EU workspace, and the refusal goes (security review of TS7B, F3 and F4).
2. `pnpm db:create --id na1 --kind shared --region na --host neon` ends `active`; `pnpm db:versions --gate` exits 0.
3. The Vercel project, its variables and the GitHub secret of docs/RUNBOOK.md, "Open the North American region"; `pnpm standby:check` when there is a standby.
4. `pnpm db:databases set --id na1 --accepts-new true`; `pnpm db:databases list` shows `client`, `admin` and `migrator` among its credentials (`regions:set` does not look at them).
5. `pnpm regions:set --id na --open true`, then `pnpm regions:set --list`. Closing again: `--open false`, always before the last accepting database of the region is closed.

## 9. What moves, by requirement

| Requirement | Moves to TS6B | Stays, done by TS7B |
| --- | --- | --- |
| Q31.42 | Neon's region `na`; no database in an unknown region; the local target through the sealed credential; TS6B's entry in `OPENING_WAITS_FOR` | regions in code and their test, a deployment without `TENANT_DATABASE_URL`, the target `regions`, `pnpm regions:set` |
| Q31.43 | the guard over TS6B's connections; the one role check | the guard, the host stage, `withCrossRegion` |
| Q31.44 | the lists side by side | every loop of `main`'s client code, `region-sweeps` |
| Q31.47 | the merged job `migrate` in the five fixtures | the step of job `deploy`, its check |
| Q31.49 | the isolation cases, K1 and K2 once more on the joined code | the cases, K1 and K2 on TS7B with `main` |

Settled, nothing owed: the founder repair of track T12D (in TS7B and in `main`); the deadlock of two `pnpm db:migrate` at once that the review of TS7BS10 saw (`main`'s migrate.ts takes the lock by asking again); one credential that does not open (TS7BS16c).
