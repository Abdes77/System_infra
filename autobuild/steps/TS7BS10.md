# TS7BS10 · Two regions for tests and for a local run (needs main with TS6A, TS7A, TS6B)

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

Tests and a local run can have an EU and a North American tenant database behind one platform database, the second one reached only through its sealed credential, as in production (Q31.42, target; design 4.4). Two things on one helper: a fast fixture of scratch databases for test files, and the local target `regions` for `pnpm dev:stack --regions`.

## Read

- packages/db/test/regions/scratch.ts; packages/db/test/registry/{scratch,sealed-path.test}.ts (how a test gives a database an own id, `hosting.settings`, and a sealed credential); packages/db/test/multi.ts
- packages/db/src/registry-write.ts (`addDatabase`, `setCredential`, `setDatabase`), packages/db/src/seal.ts (exports), packages/db/src/env.ts lines 14 to 30 and 165 to 225, packages/db/src/migrate-targets.ts (`registryEnv`)
- tools/db/lib.mjs, tools/db/setup.mjs, tools/db/local-env.test.ts; packages/db/src/migrate.ts (`migrate` with `target` and `databaseId`)

## Owns

- packages/db/test/regions/two-regions.ts, packages/db/test/regions/two-regions.test.ts, tools/db/regions-target.mjs, tools/db/test/regions-target.slow.test.ts (new)
- packages/db/src/env.ts (target `regions`), tools/db/lib.mjs (three database names), tools/db/local-env.test.ts (own cases), docs/DECISIONS.md

## Do not change

- tools/db/global-setup.mjs and vitest.config.ts: `pnpm verify` migrates no further database

## Interfaces

- `twoRegions(): Promise<{ stub(region: 'eu' | 'na'): Record<string, string | undefined>; env(region): Env; createTenant(region: 'eu' | 'na' | 'ca'): Promise<TestTenant>; naDatabase: string; euDatabase: string; sql(where: 'platform' | 'eu' | 'na', text, params?); drop(): Promise<void> }>` in packages/db/test/regions/two-regions.ts.
  Two copies of the scratch template: the first is the platform and tenant database `main` (region `eu`), the second is tenant database `na1` (region `na`, shared, active, accepting; own id `na1` in `hosting.settings`), registered with `registry-write.ts` and a key made in the file, credentials for `client`, `admin` and `migrator` (local passwords). `regions.na` is open there. `createTenant('ca')` adds, on first use, a third copy as database `ca1` (region `ca`, which `na` serves).
  `stub('na')`: `APP_REGION=na`, the platform URLs, `DATABASE_SECRET_KEYS`, `DISPATCH_TENANT_DATABASE_URL_NA1` and **no** `*_TENANT_DATABASE_URL` (each `undefined`, so `vi.stubEnv` removes it). `stub('eu')`: today's variables with `main`, and the key.
- Target `regions` of packages/db/src/env.ts: platform `erp_reg_platform`, `main` = `erp_reg_eu`; tools/db/lib.mjs creates these and `erp_reg_na`. `localDbEnv('regions')` names no `na1`.
- `ensureRegionsTarget({ log? })` in tools/db/regions-target.mjs (also a command, `tsx tools/db/regions-target.mjs`): migrates platform and `main`, registers `na1` (host `local`, region `na`) with sealed credentials under the exported local key `LOCAL_DATABASE_SECRET_KEYS` (public, for a development machine only, as `LOCAL_TENANT_SECRETS_KEYS` of tools/dev/lib.mjs), migrates it, sets it active and accepting, opens `na` in **this** platform database. Safe to run again; it refuses any other target and `APP_ENV=production`; exports `regionsTargetEnv(region)` with the variables of one API process.
- The spec lets `pnpm db:setup` register the target. It only creates the three empty databases: it runs before any migration (CI: setup, then migrate), so there is no registry to write to yet. `ensureRegionsTarget` does the rest on first use.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS10: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Roles belong to the whole local server: never create, alter or drop an `erp_*` role. Every scratch database is dropped in `drop()`, and older ones of a killed run first, as scratch.ts does.
- A test that migrates a database is a `*.slow.test.ts`; the fixture copies the template and stays under 5 s.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/db/test/regions/two-regions.test.ts`: a tenant of each region is read and written through `getTenantDb` in its own database under both environments (there is no guard yet); the `na` environment has no `main`; no URL or key in an error; the wall time of the fixture is in the report
- `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`: first run, second run, refusals; `pnpm db:migrate --target regions --all` with the local key exits 0 for `main` and `na1`
- `pnpm db:setup` exits 0 twice; `pnpm test tools/db/local-env.test.ts` passes
- docs/DECISIONS.md: who registers the target and why, the public local key

## Out of scope

The guard (TS7BS12), the stack (TS7BS15), `pnpm db:create` (TS6B). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Can the local key or the helper be used against a hosted database? Do two test files with the fixture disturb each other or the shared test database?
