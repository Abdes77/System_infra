You check names, you change nothing. You built nothing of this. Repository: /home/user/System_infra. Tracks TS6A, TS7A and TS6B were just merged into this branch; the briefs below were written before that, against their branches and TS6B's plan. The rule of your agent type to fix what you find does not apply: the only file you write is `autobuild/reports/TS7B-name-check.md`.

Read `autobuild/steps/TS7BS09.md` to `TS7BS19.md` and `autobuild/steps/TS7B-security-review.prompt.md`. For every file path, function, type, table, column, SQL function, script, command option, environment variable, test helper, check and suite they expect to **exist already** (not what a TS7B step creates itself), look it up in the code and compare name, path and signature. Do not run tests.

Confirm these first, each with file and line:

| Name | Expected |
| --- | --- |
| `listDatabases`, `knownDatabaseKind`, `databaseUrl(id, role, env)`, `tenantDatabaseIds({ role, region })` (a promise), `environmentUrl` | packages/db/src/registry.ts |
| `configuredDatabaseIds`, `expireFeed`, `readFeedHeads` | packages/db/src/change-feed.ts |
| `openTenantPool`, `tenantPool`, `databaseIdOf`, `tenantStatement` | packages/db/src/tenant-db.ts |
| `addDatabase`, `setDatabase`, `setCredential` | packages/db/src/registry-write.ts |
| `registryEnv`, `migrationTargets` | packages/db/src/migrate-targets.ts |
| `NEON_REGIONS`, `neonRegion` | packages/db/src/hosts/regions.ts; packages/db/test/hosts/regions.test.ts |
| `assertSafeDbRoleAt` | packages/db/src/role-safety.ts |
| `createScratch`, `multiEnv`, `createMultiTenant` | packages/db/test/registry/scratch.ts, packages/db/test/multi.ts |
| trigger `tenants_place`; columns `kind`, `state`, `accepts_new` of `platform.databases`; `hosting.settings` | platform 3002, 3000; tenant 3001 |
| the newest file that creates `platform_api.provision_tenant` | 2004_portal_domains_provision_merge.sql |
| `dispatchDatabaseIds`, `dispatchConfigured`, `openQueue`; how a dispatch credential is found | packages/db/src/queue.ts (track TS6C may have moved it to the registry) |
| the tenants of a schedule | `tenantsOf` in packages/jobs/src/schedules.ts (TS6C: `database_tenants`) |
| options of `pnpm db:create`, `pnpm db:databases set`, `pnpm db:migrate --all` | tools/db/create.mjs, databases.mjs, packages/db/src/migrate.ts |
| `prepareHosting`, `checkTargets`, `assertRegionMoves`, `switchVariable`; `pnpm standby:check` | tools/standby/hosting.mjs, roles.mjs |
| `node tools/deploy/regions.mjs --region`; job `deploy` | tools/deploy/regions.mjs, .github/workflows/ci.yml |
| the caps, the sums of core and all suites, free room | tools/accept/run.mjs, tools/accept/suites.json |

The report: that table with "as expected" or the right name, file and line; then one table "brief, line, name as written, what the code has" with only the rows that differ; then the number of names checked. No advice and no other findings. Your final message is one line.
