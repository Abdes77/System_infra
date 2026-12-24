# TS7BS02 · Regions in code, and a deployment that names no main tenant database

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

`packages/db/src/regions.ts` mirrors `platform.regions` and says which region this process serves (`APP_REGION`, default `eu`). A regional
deployment (`APP_REGION=na`) starts with a platform URL only: it reaches its databases through the registry later, and a `main` there would be the EU's
database (Q31.42; design 2.15, 2.20). With `APP_REGION` unset, empty or `eu` nothing changes.

## Read

- packages/db/src/env.ts (whole); packages/db/test/env-urls.test.ts; packages/db/test/migrate/env.test.ts
- packages/db/src/queue.ts lines 584 to 616 and 896 to 912; packages/db/src/role-safety.ts lines 55 to 90; `tenantDatabaseIds` in packages/db/src/change-feed.ts
- packages/server/src/domain.ts lines 326 to 380 (`settingsRefusal`); packages/server/src/routes/health.ts lines 1 to 90; packages/server/src/health/facts.ts lines 150 to 198
- packages/db/migrations/platform/3110_regions.sql; packages/db/test/regions/scratch.ts; packages/db/test/write-path/exports.test.ts (its list of exports)

## Owns

- packages/db/src/regions.ts, packages/db/test/regions/agree.test.ts, packages/db/test/regions/env.test.ts (new); packages/db/src/{env,queue,index}.ts; packages/db/test/write-path/exports.test.ts (own lines)
- packages/server/src/domain.ts (one more refusal), packages/server/test/regions/setting.test.ts (new); .env.example (`APP_REGION`); docs/DECISIONS.md

## Do not change

- packages/db/test/migrate/env.test.ts, packages/server/test/tenant-domain/**, packages/db/src/tenant-db.ts; the existing cases of env-urls.test.ts

## Interfaces (`packages/db/src/regions.ts`, exported from `@erp/db`; pure, no database)

```ts
export const CONTROL_PLANE_REGION = 'eu';
export const REGIONS: Readonly<Record<string, { servingRegion: string; hostingRegion: string | null }>>;   // eu, na, ca as in 3110; "open" lives only in the table
export function servingRegion(region: string): string;                 // the region itself when unknown, as platform.serving_region
export function servedDatabaseRegions(region: string): string[];       // na -> ['ca', 'na'], eu -> ['eu']
export function appRegion(env?: Env): string;                          // APP_REGION at call time, trimmed, lower case; '' or unset -> 'eu'
export function isRegionalDeployment(env?: Env): boolean;              // appRegion(env) is not the control plane's
export function appRegionProblem(env?: Env): string | null;            // set, but no region that serves itself (also 'ca')
export function regionCursor(name: string, env?: Env): string;         // name, or `<name>.<region>` in a regional deployment
```

- `appRegion` reads `process.env.APP_REGION` by that name (check `env-example` then asks for the line in .env.example). It never throws: with an unfit value it returns that value, which
  serves no tenant, and the client and portal APIs answer 503 on every route with the health reason `app-region-invalid` (one more entry of `settingsRefusal`, as `tenant-domain-invalid`). The staff API does not ask.
- env.ts: in a regional deployment `loadDbEnv`, `platformUrlOf` and `tenantUrlOf` work without `TENANT_DATABASE_URL` for the roles `client` and `dispatch`: `tenantUrls` then lacks `main`, `<ID>` names work as before.
  `admin` and `migrator` keep the requirement. `tenantUrlOf` and `loadDbEnv` must go on agreeing for every environment (env-urls.test.ts compares them: add regional environments to its list, change no case).
  `process.env` stays unscanned on the request path (its comment says why).
- queue.ts: `dispatchConfigured` is also true in a regional deployment that names any `DISPATCH_TENANT_DATABASE_URL_<ID>`; `openQueue` without `databaseId` keeps meaning `main`.
- .env.example, section "Application": `APP_REGION=` with "client and portal: the region this deployment serves (eu when empty; na on the North American client project). It decides which tenants it answers and which databases it may touch; a regional project sets no TENANT_DATABASE_URL."

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS02: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/db/test/regions/agree.test.ts`: `REGIONS` equals the rows of `platform.regions` (id, serving, hosting region) and `servingRegion` equals `platform.serving_region` for every row and an unknown id; it fails when either side changes alone
- `pnpm test packages/db/test/regions/env.test.ts`: every rule of `appRegion`, `appRegionProblem`, `regionCursor` and the env rules above, per role; with `APP_REGION` unset every error of today stays word for word
- `pnpm test packages/db/test/env-urls.test.ts` and `pnpm test packages/db/test/migrate/env.test.ts` pass
- `pnpm test packages/server/test/regions/setting.test.ts`: `APP_REGION=ca` and `=xx` answer 503 with `app-region-invalid` on the client and the portal API; unset, empty, `eu` and `na` start with nothing else set; the staff API is not touched
- docs/DECISIONS.md has a line for the 503 and for `admin` and `migrator` keeping the requirement

## Out of scope

Who may use a region (TS7BS03, TS7BS12), the local target `regions` (TS7BS10), sealed credentials. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Can a process with a wrong or missing `APP_REGION` ever serve another region's tenants? Does any path still need `main` in a regional deployment (health, role check, queue)?
