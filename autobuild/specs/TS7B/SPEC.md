# Spec of track TS7B: the North American region (regions as data, signup, guard, loops, hosting)

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, North
American part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, sections 2.15
to 2.20, 3.3, 4.4, 5.4, 6.2. Step ids `TS7BS01` to `TS7BS11`. Migrations: platform `3110` and `3111`; no
online step. Branch `claude/final-build-ts7b`.

Words: *database region*, *serving region*, *regional deployment* as in the design;
`appRegion()` is the deployment's `APP_REGION` (default `eu`).

## Where the track starts

Needs TS6A (registry with `region`, `tenantDatabaseIds({ region })`, the placement trigger
`platform.tenants_place`, sealed credentials), TS6B (`hosts/regions.ts`, `pnpm db:create`), T01A
(the `deploy` job of `.github/workflows/ci.yml` and its secrets, `tenantDomain()`,
`platform_api.billing_stage`, the sign-in library behind functions) and TS7A
(`tools/deploy/regions.mjs`, `tools/standby/targets.json`). The planner compares every name here
with the code as merged; where a detail differs, the code wins and the step report says so.

The code today: the client API resolves a hostname through `platform_api.resolve_host`
(`packages/server/src/middleware/host.ts`); `packages/server/src/adapters/hosting.ts` attaches
domains to one project (`HOSTING_PROJECT_ID`); the cron's `jobs` list
(`packages/server/src/cron.ts`) and later tracks' loops walk tenants with `sweep_tenants`;
`loadDbEnv` requires `TENANT_DATABASE_URL`; `signup.start` has no region.

## Requirements

- **Q31.40 Regions as data.** Platform `3110_regions.sql` as design 3.3: `platform.regions`
  seeded `eu`, `na`, `ca`; `platform.signups.region` (default `eu`);
  `platform.serving_region(text)`; `platform_api.regions_open()`,
  `platform_api.signup_set_region(uuid, text)` (`SIGNUP_NOT_FOUND`, `SIGNUP_PROVISIONED`,
  `REGION_CLOSED`), `platform_api.sweep_region_tenants(text, uuid, int)` (`INVALID_LIMIT`), the
  index; tenancy §3 rows with record lines; `packages/db/test/regions/functions.test.ts`.
  `pnpm db:migrate` twice; `pnpm check:migrations`.
- **Q31.41 Region of a new tenant.** Platform `3111_tenants_region.sql`: trigger `tenants_choose_region` (design 2.16) fires before
  `tenants_place`; a tenant provisioned from a signup with region `na` lands in a shared database
  of region `na`, or `NO_DATABASE` when none accepts; tenants made without a signup keep their
  database's region; the frozen `platform-api.test.ts` passes unchanged. The `provision_tenant`
  row of tenancy §3 gets its appended sentence and record line.
- **Q31.42 Regions in code.** `packages/db/src/regions.ts` (`REGIONS`, `servingRegion`,
  `appRegion`, `CONTROL_PLANE_REGION`, `isRegionalDeployment`); a test fails when it and
  `platform.regions` disagree. `loadDbEnv` does not require `TENANT_DATABASE_URL` in a regional
  deployment. Local target `regions` (design 4.4) created and registered by `pnpm db:setup`.
  `hosts/regions.ts` maps `na`. `pnpm regions:set --id <id> --open true|false` as the migrator.
- **Q31.43 The guard.** Host stage: a tenant whose serving region is not `appRegion()` answers
  `404` and logs `region.misrouted`. `getTenantDb` for the role `client` throws `WrongRegionError`
  (`WRONG_REGION`) for a database of another serving region before connecting, except inside
  `withCrossRegion('provision', fn)`, which only `packages/server/src/provision.ts` may call (a
  test reads the sources). tenancy §4.1 gets its appended sentence and record line.
- **Q31.44 Loops per region.** `sweepLocalTenants` (`packages/server/src/regions/sweep.ts`) over
  `sweep_region_tenants(appRegion(), …)`; every loop over tenants in `apps/client`, `apps/worker`,
  `packages/server` and `packages/jobs` uses it, and loops over databases filter by the database
  regions the deployment serves; `tools/checks/region-sweeps.mjs` (in `pnpm check`, with
  fixtures) fails on a direct `sweep_tenants` call there. A test: the EU cron's run makes 0
  statements on the North American database; the North American run handles only its tenants.
- **Q31.45 Signup with a region.** `signup.regions` (feature `core`, scope `app`, effect `read`)
  and `signup.start`'s `region` (`VALIDATION` code `region_closed`); the staff tenant creation
  takes `region`; the catalog texts of the region names in every catalog language. The radio
  group on the signup page (shown when two regions or more are open, `start`/`end` layout) and
  its `e2e/a11y` scan with two regions open are deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q31.46 Hostnames on the region's project.** `hostingFor(region)` with
  `HOSTING_PROJECT_ID_<REGION>`; provisioning of a tenant whose serving region is not `eu`
  attaches `<subdomain>.<tenant domain>` to that project; custom domains and their re-check use
  the tenant's region. Tests with the mock adapter: the North American project gets the name,
  the EU project never does.
- **Q31.47 The North American deployment.** The `deploy` job deploys the North American client
  project when `VERCEL_CLIENT_NA_PROJECT_ID` is set, from the same commit, with its region
  rewritten to `iad1` by `tools/deploy/regions.mjs`; `tools/checks/ci-workflow.mjs` and
  `deploy-config.mjs` accept it and refuse a North American deployment without the rewrite;
  `targets.json` gets `client-na` (`region: "na"`). `.env.example` lists `APP_REGION`,
  `HOSTING_PROJECT_ID_<REGION>` with which project needs each.
- **Q31.48 Local regions and the browser.** `tools/dev/region-router.mjs`; `pnpm dev:stack
  --regions` (router, EU API, North American API, stopped on exit); a Playwright project
  `regions` run by `pnpm test:e2e`; `e2e/regions/signup-na.spec.ts`: with `na` open, a signup in North America (started through `signup.start` with `region`, since the radio group is deferred) ends in a workspace served by the North American process, a record created there
  is in `erp_reg_na`, and the EU process answers `404` for that host (KRG3).
- **Q31.49 Isolation.** The six cases of design 5.4 in
  `packages/server/test/isolation/regions.test.ts` (titles `regions: …`, KRG2); K1 0 leaks, the
  new procedure covered; K2 100 %.
- **Q31.50 Documents.** Added lines only: `docs/ARCHITECTURE.md` (section 1: regions and the second
  project; section 3: `platform.regions`, `signups.region`, the two triggers' order; section 4: the
  guard; section 18: `APP_REGION`, `HOSTING_PROJECT_ID_<REGION>`), `docs/RUNBOOK.md` ("Open the
  North American region": the project, its variables, `db:create`, `regions:set`; "A request
  reached the wrong region": `region.misrouted`), `docs/HOWTO.md` ("Add a region"),
  `docs/HUMAN_TODO.md` (the TS7B lines of design section 8), `docs/THREAT_MODEL.md` (misrouting,
  cross-region access).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG2 region guard | 100 % of the cases of design 5.4 | `pnpm test packages/server/test/isolation/regions.test.ts` |
| KRG3 North American signup | passes | `pnpm test:e2e --project regions` |
| K1 isolation | 0 leaks; every tenant table and procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (one migration) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3` … `pnpm kpi:k7` |

## What changes for people using the app

Nothing while only the EU is open. Once the owner opens North America: the signup page asks
where the data is stored; North American workspaces are served in North America, and until TS7E
each of their requests also reads the EU platform database (slower, and down when the EU is down).

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step; the wording is design 6.2.

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3: rows `regions_open`, `signup_set_region`, `sweep_region_tenants` | TS7BS01 |
| `docs/contracts/tenancy.md` | §3: the `provision_tenant` row's region sentence | TS7BS02 |
| `docs/contracts/tenancy.md` | §4.1: the region guard | TS7BS04 |

Expected to pass unchanged: every test of `tools/contract-frozen.json`.

## Out of scope

- Copies in the region, signed delivery, sessions checked in the region, usage pushed back,
  provisioning inside the region: TS7E.
- Moving a tenant between regions, export and deletion per region: TS7F.
- A staff console in North America; a router in front of the hosting provider (design 2.17).
- Creating the North American project, database or buckets (owner, `docs/HUMAN_TODO.md`).

## Decisions taken by default

- Regions are a table, names come from the catalog (design 2.15).
- The signup carries the region; a trigger named to sort before `tenants_place` sets it (2.16).
- Hostnames are attached to the region's hosting project; no router (2.17).
- Misrouted requests answer `404`; client pools refuse other regions, with one named exception
  for provisioning until TS7E (2.18).
- Loops use `sweep_region_tenants`; `sweep_tenants` stays for staff code (2.19).
- One `AUTH_SECRET` for every region (2.20).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS7BS06 (part) | Radio group of regions on the signup page when two regions or more are open; its `e2e/a11y` scan | `signup.regions`, `signup.start` (`region`) |

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7BS01 | Regions table and functions | build | Platform `3110` (table, column, functions, index); `platform-api.ts` methods; Drizzle; `functions.test.ts`; tenancy §3 rows with record lines. Proven by that test, `pnpm db:migrate` twice, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q31.40 |
| TS7BS02 | Region of a new tenant | build | Platform `3111_tenants_region.sql`: `platform.tenants_choose_region` and its trigger (a file of its own, so this step changes no applied file); `packages/db/test/regions/placement.test.ts`; tenancy §3 `provision_tenant` row with a record line. Proven by that test, `pnpm test:contract packages/db/test/contract/platform-api.test.ts` | opus, high | fable, high | Q31.41 |
| TS7BS03 | Regions in code, local target, operator command | build | `regions.ts`, `loadDbEnv` change, target `regions` in `env.ts`, `tools/db/lib.mjs`, `pnpm db:setup`; `hosts/regions.ts` `na`; `tools/regions/set.mjs`; `packages/db/test/regions/agree.test.ts`, `env.test.ts`. Proven by `pnpm db:setup`, those tests | opus, medium | opus, medium | Q31.42 |
| TS7BS04 | The guard | build | Host-stage refusal, `WrongRegionError`, `withCrossRegion`, `region.misrouted`; `packages/server/test/regions/guard.test.ts`, the source test for `withCrossRegion`; tenancy §4.1 with a record line. Proven by those tests, `pnpm test:contract` | opus, high | fable, high | Q31.43 |
| TS7BS05 | Loops per region | build | `sweep.ts`; every loop converted; database loops filtered; `tools/checks/region-sweeps.mjs` with fixtures in `pnpm check`; `packages/server/test/regions/loops.test.ts` (statement counter). Proven by that test, `pnpm check` | opus, high | opus, high | Q31.44 |
| TS7BS06 | Signup with a region | build | `signup.regions`, `signup.start` region, staff creation region; catalog texts; `packages/server/test/signup/region.test.ts`. Proven by that test | sonnet, high | opus, medium | Q31.45 |
| TS7BS07 | Hostnames on the region's project | build | `hostingFor(region)`; provisioning, custom domains and re-check by region; `packages/server/test/regions/hosting.test.ts`. Proven by that test | sonnet, high | opus, medium | Q31.46 |
| TS7BS08 | The North American deployment | build | `deploy` job entry, `ci-workflow.mjs`, `deploy-config.mjs` and fixtures; `targets.json` `client-na`; `.env.example`. Proven by `pnpm check` | sonnet, medium | opus, medium | Q31.47 |
| TS7BS09 | Local regions and the browser suite | build | `region-router.mjs`, `dev:stack --regions`, Playwright project `regions`, `e2e/regions/signup-na.spec.ts`. Proven by `pnpm test:e2e --project regions`; every started server stopped | opus, high | opus, medium | Q31.48 |
| TS7BS10 | Isolation cases and harden | harden | The six cases of design 5.4 (`regions: …`); what the reviews of TS7BS01, TS7BS02, TS7BS04 left open; `docs/THREAT_MODEL.md` lines. The review reads the guard, the sweeps, the trigger and the new functions end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q31.43, Q31.44, Q31.49 |
| TS7BS11 | Acceptance and documents | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table through `pnpm accept:run` with the suites this track adds (`regions-guard`, `e2e-regions`); then the added lines of Q31.50 | sonnet, medium | sonnet, medium | all, Q31.50 |

Order: TS7BS01, then TS7BS02 and TS7BS03 (independent), TS7BS04 (after TS7BS03), TS7BS05
(after TS7BS04), TS7BS06 (after TS7BS02), TS7BS07 (after TS7BS02), TS7BS08 (after TS7BS03),
TS7BS09 (after TS7BS05, TS7BS06, TS7BS07), TS7BS10, TS7BS11. `docs/contracts/tenancy.md` is
changed in TS7BS01, TS7BS02 and TS7BS04, each with its own record line.

## Rule from track T01A (9 December 2026)

Migration `0126` (track T01A) restores `provision_tenant`, `signup_insert` and `domain_request`
with the safe search path (ending in `pg_temp`) after TSEC1's `0090`. A track that changes any of
these three functions re-creates it in a migration numbered after `0126` within its own block,
keeps finding F-02 closed (its test stays green) and keeps the `pg_temp` rule of TSEC1's catalog
check. Do not reuse migration number `1499` (T01A used it inside part 14's block).
