# TS7BS04 · Loops over tenants stay in the deployment's region

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

Every loop over tenants in client code visits only tenants the deployment serves, so an EU cron never works on a North American tenant and the other way round, and the two crons, which share one platform database, do not share a position
(Q31.44, tenant half; design 2.19). A check keeps later loops from going back. Loops over databases follow in TS7BS13. With `APP_REGION` unset and only `eu` tenants, every loop does what it did.

## Read

- packages/db/src/regions.ts; `sweep_region_tenants` and `billing_notices_claim_region` in packages/db/src/platform-api.ts
- packages/server/src/routes/cron.ts, packages/server/src/usage-sweep.ts lines 110 to 170, packages/server/src/billing/advance-job.ts, packages/server/src/feed/expire-job.ts
- packages/jobs/src/schedules.ts lines 70 to 135, packages/jobs/src/rebuild.ts lines 50 to 130, tools/jobs/rebuild.ts
- packages/server/test/background/cron.test.ts lines 1 to 75, packages/server/test/billing/advance-support.ts, packages/jobs/test/{schedules,rebuild}.test.ts (their tenant seams)
- docs/HOWTO.md "Add a check"; tools/checks/staff-jobs.mjs (a check that reads source files) and its fixtures

## Owns

- packages/db/src/region-sweep.ts (new), packages/db/src/index.ts and packages/db/test/write-path/exports.test.ts (own lines)
- the five loop files above; tools/checks/region-sweeps.mjs, tools/checks/fixtures/region-sweeps/**, tools/checks/index.json (one entry)
- tools/jobs/rebuild.ts (its output line) and its test; packages/server/test/regions/loops.test.ts, packages/jobs/test/region-loops.test.ts (new); docs/DECISIONS.md
- the narrowing mocks of cron.test.ts and advance-support.ts: only so that they narrow the new functions too; no assertion changes

## Do not change

- in packages/server/src/feed/expire-job.ts everything but the cursor's name (track TS6A rewrites its list of databases)
- `sweep_tenants` itself, packages/db/src/{outbox,online,logs-switch}.ts (owner tools, and `processOutbox`, whose clause 5.4 names `sweep_tenants`; its one caller in the cron passes a tenant)

## Interfaces

- `sweepLocalTenants(after: string | null, limit: number, opts?: { role?: 'client' | 'admin'; api?: Pick<PlatformApi, 'sweep_region_tenants' | 'sweep_tenants'>; env?: Env }): Promise<string[]>` in packages/db/src/region-sweep.ts, exported from `@erp/db`
  (not packages/server/src/regions/sweep.ts as the design says: packages/jobs needs it and may not import the server). Role `client` (default: the process role): `sweep_region_tenants(appRegion(), after, limit)`. Role `admin`: `sweep_tenants`, every region, because staff code is not split.
  When the function does not exist yet (SQLSTATE `42883`: a worker released before the migration ran) and the deployment is the control plane's: `sweep_tenants` and one log line per process; in a regional deployment the error stands.
- Converted: the cron route (it passes its own `api`), `sweepUsage`, `tenantsOf` of schedules.ts, `activeTenants(role)` of rebuild.ts; `runBillingAdvance` claims with `billing_notices_claim_region(appRegion(), …)` (`billing_advance` changes platform rows only and stays).
- Cursors of work that now runs once per region go through `regionCursor(name)`: `cron.sweep`, `billing.advance`, `feed.expire` (otherwise the EU's run would silence the other region's for ten minutes). `usage.sweep:<tenant>` and `money.rates.fetch` (platform rows, once for all) stay. The exported constants keep their values.
- `pnpm jobs:rebuild` (tools/jobs/rebuild.ts), run by an operator after a lost queue, goes through `activeTenants`: it prints the region it served (`jobs:rebuild ok region=eu …`), so nobody takes one region for all; `For docs:` says "once per region, with that project's variables".
- `tools/checks/region-sweeps.mjs`: fails on `.sweep_tenants(`, `platform_api.sweep_tenants`, `.billing_notices_claim(` in `apps/client/**`, `apps/worker/**`, `packages/server/**`, `packages/jobs/**`, files under `test/` and `*.test.ts` left out; the message names `sweepLocalTenants`. Fixtures: `direct-sweep`, `direct-sql`, `direct-notices`.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS04: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/regions/loops.test.ts`: the cron route under `APP_REGION` unset and `na`, on the file's own tenants of regions `eu`, `na`, `ca` and own cursors: each run visits exactly its tenants; two runs in turn do not move each other's cursor; `runBillingAdvance` hands on only its region's notices and the other region's stay claimable; the feed cursor of one region does not hold back the other; the fallback on `42883`
- `pnpm test packages/jobs/test/region-loops.test.ts`: schedules and rebuild likewise; the admin role sees every region; `pnpm test tools/jobs` proves the printed region
- `pnpm test packages/server/test/background/cron.test.ts packages/server/test/usage-sweep packages/server/test/feed/expire-job.test.ts packages/server/test/billing` and `pnpm test packages/jobs/test/schedules.test.ts packages/jobs/test/rebuild.test.ts` pass
- `node tools/checks/region-sweeps.mjs` exits 0 and `pnpm check:selftest` proves its fixtures fail
- docs/DECISIONS.md: the place of `sweepLocalTenants`, the fallback, the cursors per region

## Out of scope

Loops over databases (drain, worker, the list of `feed-expire`): TS7BS13. Staff code (`packages/server-admin`). Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Read the diff of cron.test.ts and advance-support.ts: only the new functions are narrowed to the file's own tenants, no assertion and no case changed.
- Find every other walk that could reach a tenant of another region: `git grep -n "job_cursor_\|tenant_runtime\|platformApi()" packages/server/src packages/jobs/src apps/worker`. Is work that must happen once for everybody still done once, and work per region done in each?
