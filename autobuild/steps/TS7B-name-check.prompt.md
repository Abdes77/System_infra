You check names, you change nothing. You built nothing of this. Repository: /home/user/System_infra. Track TS6B was just merged into this branch (autobuild/reports/TS7B-merge-TS6B.md); the briefs below were written before that, against its branch and plan. The rule of your agent type to fix what you find does not apply: the only file you write is `autobuild/reports/TS7B-name-check-2.md`.

The first check (autobuild/reports/TS7B-name-check.md, 23 December 2026) compared everything that comes from TS6A and TS7A and marked what "waits for TS6B". Read its tables, then `autobuild/steps/TS7BS16b.md`, `TS7BS11b.md`, `TS7BS17.md`, `TS7BS18.md`, `TS7BS19.md` and `autobuild/steps/TS7B-security-review.prompt.md`. For every file path, function, type, table, column, SQL function, script, command option, environment variable, test helper, check and suite they expect to **exist already** (not what the step creates itself), look it up in the code and compare name, path and signature. Do not run tests.

Confirm these first, each with file and line:

| Name | Expected |
| --- | --- |
| `addDatabase`, `setDatabase`, `setCredential`, `openCredential`, `requireSafeRoles`, `requireMigrated`, `DatabasesError` | packages/db/src/registry-write.ts, re-exported by tools/db/databases.mjs |
| `registryEnv(target, env)`, `migrationTargets(env)`, `migratorDatabaseIds(env)` | packages/db/src/migrate-targets.ts |
| `migrate({ databaseId })`, `migrate({ all })`, `migrateFlagsFromArgs`; options `--all`, `--database`, `--parallel` | packages/db/src/migrate.ts |
| `assertSafeDbRoleAt(kind, urls)`, and `check`, which `assertSafeDbRole` shares | packages/db/src/role-safety.ts |
| `NEON_REGIONS`, `neonRegion(region)` | packages/db/src/hosts/regions.ts; packages/db/test/hosts/regions.test.ts |
| `createDatabase`, `removeDatabase`, stage `registered` | packages/db/src/create.ts |
| options of `pnpm db:create`; `CREATABLE_HOSTS` with `neon` | tools/db/create.mjs, packages/db/src/create.ts |
| `pnpm db:versions [--gate] [--target <t>]` | tools/db/versions.mjs |
| table `platform.database_versions` | platform 3010 |
| job `migrate` runs `pnpm standby:migrate --all`, then `pnpm db:versions --gate` | .github/workflows/ci.yml, tools/checks/ci-workflow.mjs and every fixture of ci-workflow |
| `servedDatabaseIds` (states, staff code) | packages/server-admin/src/fleet/databases.ts; this track's lists are `localDatabaseIds`, `localDispatchIds` in packages/db/src/region-sweep.ts |
| the newest file that creates `platform_api.provision_tenant` | 3111_provision_tenant_region.sql |
| `provisionState` (track T12D) | packages/server/src/provision.ts: there or not |
| `dispatchDatabaseIds`, the lanes of the worker, `database_tenants` (track TS6C) | packages/db/src/queue.ts, packages/jobs/src/: changed or not |
| the two cases with a made-up region | tools/db/databases.test.ts, "never places a tenant on a preparing database", "reports DATABASE_IN_USE as a plain sentence" |
| the caps, the sums of core and all suites, free room | tools/accept/run.mjs, tools/accept/suites.json |

Also: what in TS6B's code and tests calls something TS7BS09 to TS7BS16 changed (`openTenantPool`, `tenantPool`, `assertSafeDbRole`, `dispatchDatabaseIds`, `drainOnce`, `startWorker`, `prepareHosting`, `localDbEnv`, `databases` of tools/db/lib.mjs), one line each.

The report: that table with "as expected" or the right name, file and line; then one table "brief, line, name as written, what the code has" with only the rows that differ; then the callers; then the number of names checked. No advice and no other findings. Your final message is one line.
