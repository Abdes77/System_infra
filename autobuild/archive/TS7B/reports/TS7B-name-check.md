# TS7B: names of the briefs against the merged code

Checked on 23 December 2026 at 108bb15d (TS6A 97c0c027 and TS7A 3e2d258f merged). "waits for TS6B" names the step of that track which makes it, read on origin/claude/final-build-ts6b (d57dfaf72); "on its branch" means built there, not merged. Line numbers of "brief, line" are those of the briefs before the replan of this day.

## Names to confirm first

| Name | Result |
| --- | --- |
| `listDatabases`, `knownDatabaseKind`, `databaseUrl(id, role, env)`, `tenantDatabaseIds({ role, region })` (a promise), `environmentUrl` | as expected: packages/db/src/registry.ts:116, 134, 230, 247, 203 |
| `configuredDatabaseIds`, `expireFeed`, `readFeedHeads` | as expected: packages/db/src/change-feed.ts:148, 138, 107 |
| `openTenantPool`, `tenantPool`, `databaseIdOf`, `tenantStatement` | as expected: packages/db/src/tenant-db.ts:307, 217, 379, 348 |
| `addDatabase`, `setDatabase`, `setCredential` | tools/db/databases.mjs:234, 325, 413. packages/db/src/registry-write.ts waits for TS6B (TS6BS06, on its branch), which re-exports them from tools/db/databases.mjs |
| `registryEnv`, `migrationTargets` | waits for TS6B (TS6BS07, on its branch): packages/db/src/migrate-targets.ts. Today `commandEnv`, packages/db/src/env.ts:237, which drops `DATABASE_SECRET_KEYS` with `--target` |
| `NEON_REGIONS`, `neonRegion` | waits for TS6B (TS6BS05, which itself waits for track T11F): packages/db/src/hosts/regions.ts and packages/db/test/hosts/regions.test.ts |
| `assertSafeDbRoleAt` | waits for TS6B (TS6BS01, on its branch): packages/db/src/role-safety.ts. Today that file has `unsafeRoleReason(sql, role, kind)` (:54, exported) and the private `check(kind, urls)` (:78) and `unsafeReason(url, kind)` |
| `createScratch`, `multiEnv`, `createMultiTenant` | as expected: packages/db/test/registry/scratch.ts:46 (prefixes `erp_ts6a_<word>_` only, answers a name), packages/db/test/multi.ts:38, 61 |
| trigger `tenants_place`; columns `kind`, `state`, `accepts_new` of `platform.databases`; `hosting.settings` | as expected: platform 3002:106; platform 3000:8 to 11; tenant 3001:26 |
| the newest file that creates `platform_api.provision_tenant` | as expected: 2004_portal_domains_provision_merge.sql:17 (region of `main` read in line 83) |
| `dispatchDatabaseIds`, `dispatchConfigured`, `openQueue`; how a dispatch credential is found | as expected: packages/db/src/queue.ts:625, 607, 910; from the environment only, `DISPATCH_TENANT_DATABASE_URL[_<ID>]` (track TS6C is not merged) |
| the tenants of a schedule | as expected: `tenantsOf`, packages/jobs/src/schedules.ts:81, over `sweepLocalTenants` (`database_tenants` is TS6C's, not merged) |
| options of `pnpm db:create`, `pnpm db:databases set`, `pnpm db:migrate --all` | `db:create`: waits for TS6B (TS6BS11). `db:databases set`: as expected, tools/db/databases.mjs:64 (`--accepts-new`, `--state`, `--max-tenants`, `--max-bytes`, `--host`, `--provider-ref`). `--all`: waits for TS6B (TS6BS07, on its branch) |
| `prepareHosting`, `checkTargets`, `assertRegionMoves`, `switchVariable`; `pnpm standby:check` | as expected: tools/standby/hosting.mjs:160, 106, 538, 89; `runCheck`, tools/standby/roles.mjs:164 |
| `node tools/deploy/regions.mjs --region`; job `deploy` | as expected: tools/deploy/regions.mjs:109; .github/workflows/ci.yml:154 |
| the caps, the sums of core and all suites, free room | tools/accept/run.mjs:22, 23: 12,600 and 16,200 s. tools/accept/suites.json: 91 suites, core 12,275 s (325 free), all 16,180 s (20 free) |

## Names that differ

| Brief, line | Name as written | What the code has |
| --- | --- | --- |
| all, 4 | `ls … registry-write.ts tools/db/create.mjs …` | both wait for TS6B (TS6BS06; TS6BS10 and TS6BS11) |
| TS7BS08, 20 | packages/db/test/regions/scratch.ts to use the merged `createScratch` | another shape: takes a prefix of TS6A's form, answers a name; no `stub`, `sql`, `drop` |
| TS7BS08, 30; TS7BS13, 15 | `database_tenants`, the list of lanes | track TS6C, not merged |
| TS7BS09, 63 | K4 "holds back 3110 to 3112" | every migration `main` does not have: platform 3000, 3002, 3100, 3110 to 3112, tenant 3001, 3101 (tools/rehearse/upgrade.mjs, "Hold mode"). `pnpm kpi:k4` runs `pnpm rehearse:upgrade` (tools/kpi/k4.mjs:148) |
| TS7BS10, 15, 30 | packages/db/src/registry-write.ts, `registryEnv` | tools/db/databases.mjs; `commandEnv` |
| TS7BS10, 15 | env.ts lines 14 to 30 and 165 to 225 | 21 to 32 (`dbTargets`), 158 to 260 (`localDbEnv` :196, `commandEnv` :237) |
| TS7BS10, 16 | `migrate` with `databaseId` | waits for TS6B (TS6BS07); today the platform and every tenant database of the environment |
| TS7BS10, 53 | `pnpm db:migrate --target regions --all` | `--all` waits for TS6B (TS6BS07) |
| TS7BS11, 14, 20, 24, 47 | packages/db/src/hosts/regions.ts, its test, `NEON_REGIONS` | waits for TS6B (TS6BS05) |
| TS7BS11, 15 | `registryEnv` | waits for TS6B (TS6BS07); the command needs the platform URL only, `commandEnv` |
| TS7BS11, 20, 25 | `addDatabase` in registry-write.ts | tools/db/databases.mjs:234 today; the file waits for TS6B (TS6BS06) |
| TS7BS11, 47 | tools/db/databases.test.ts passes unchanged | its cases at 337 and 397 add databases in regions such as `z1a2b3c4d`, which `platform.regions` (`^[a-z]{2,8}$`) cannot hold |
| TS7BS12, 16 | signup.ts lines 205 to 290 | `ready` :102, `status` :269 to 328 |
| TS7BS12, 25 | early tests that plant a `na` tenant in `main`'s database | also packages/server/test/regions/unavailable.test.ts:23 (merge of TS7A) |
| TS7BS12, 48, 49 | `provisionState` | track T12D (claude/final-build-t12d-a, packages/server/src/provision.ts:194 there), not merged |
| TS7BS13, 16, 33 | `assertSafeDbRoleAt` | waits for TS6B (TS6BS01); the private `check` of the same file does the same |
| TS7BS13, 29 | `servedDatabaseIds` (new) | free here, but TS6B gives the name to another list (TS6BS09, packages/server-admin/src/fleet/databases.ts) |
| TS7BS13, 34 | the check forbids `dispatchDatabaseIds(` in packages/jobs | the test helper packages/jobs/src/testing.ts:60 calls it |
| TS7BS14, 26, 55 | the existing cases of tools/standby/test stay | hosting.test.ts:191 expects exactly the targets `client` and `admin` |
| TS7BS18, 14 | free room of `records:slow`, `kpi:rollout`, `kpi:billing` | timeouts now 40, 60 and 370 s |
| TS7BS19, 13 | `pnpm backup:verify --registry`, `BACKUP_DATABASES=registry` | track TS6C, not merged (tools/backup/verify.mjs has no `--registry`) |
| TS7BS19, 14 | `pnpm db:create --region na --kind shared --host neon --id na1` | waits for TS6B (TS6BS11, TS6BS05a for `neon`) |
| security review, 13 | `assertSafeDbRoleAt` (by its file) | waits for TS6B (TS6BS01) |

Names checked: 360 (189 paths, 151 identifiers, 20 package scripts). Of those expected to exist, 5 paths and 3 identifiers wait for TS6B, 1 identifier for T12D, 1 for TS6C; the rest that is missing is what the steps make themselves.
