# TS7BS01 · Regions are data: the table, the signup's region and the four functions

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

The platform database knows its regions, a signup carries the region its workspace will live in, and four functions answer what the
code needs: the open regions, setting a signup's region, the active tenants a region serves, and the billing notices due in a region.
Later steps put everything on them (Q31.40; design docs/design/part-31.md 2.15, 3.3). Nothing changes for anybody yet: only `eu` is open.

## Read

- docs/HOWTO.md: "Add a migration", "How to add a definer function", "How to change a frozen contract"
- packages/db/migrations/platform/0644_billing_notices.sql lines 100 to 221 (`billing_notices_claim`); `sweep_tenants` in 0090_functions_search_path_pg_temp.sql; 1100_fleet_tenants_created_idx.sql
- packages/db/src/schema/platform.ts lines 1 to 147; `sweep_tenants`, `signup_set_offer`, `billing_notices_claim` in packages/db/src/contract.ts and platform-api.ts
- packages/server/test/isolation/platform-api.test.ts lines 60 to 80, 125 to 160, 318 to 362; `createFromScratchTemplate` in packages/db/src/testing.ts
- docs/contracts/tenancy.md §3 (its table only)

## Owns

- packages/db/migrations/platform/3110_regions.sql, 3112_tenants_region_idx.sql (new); packages/db/src/{contract,platform-api}.ts, packages/db/src/schema/platform.ts
- packages/db/test/regions/scratch.ts, packages/db/test/regions/functions.test.ts, packages/server/test/isolation/regions.test.ts (new); the wiring files named under "Rules"
- docs/contracts/tenancy.md §3 (four rows), tools/contract-frozen.json (by the command), docs/THREAT_MODEL.md (one added row `CF-TS7B-1`), docs/RUNBOOK.md (added lines, below), docs/DECISIONS.md

## Do not change

- packages/*/test/contract/** (they pass unchanged), every existing migration; `sweep_tenants` and `billing_notices_claim` keep their bodies

## Interfaces

`3110_regions.sql`, one transaction, additive:

- `platform.regions`: `id text primary key check (id ~ '^[a-z]{2,8}$')`, `serving_region text not null references platform.regions (id)`,
  `open boolean not null default false`, `hosting_region text check (hosting_region ~ '^[a-z]{3}[0-9]$')`, `created_at timestamptz not null default now()`.
  Rows: `eu` (serves itself, open, `fra1`), `na` (serves itself, closed, `iad1`), `ca` (served by `na`, closed, null). `erp_client` gets nothing on it; take insert, update and delete back from `erp_admin` (only the migrator changes it).
- `alter table platform.signups add column region text not null default 'eu'` (no foreign key: the function below checks it).
- `platform.serving_region(p_region text) returns text`, stable, invoker, no grant and `revoke all … from public` (PostgreSQL gives EXECUTE to everybody by default): the row's `serving_region`, or `p_region` when there is none.
- `platform_api.regions_open() returns table (id text)`: open regions that serve themselves, `eu` first, then by id.
- `platform_api.signup_set_region(p_signup_id uuid, p_region text) returns void`: `SIGNUP_NOT_FOUND`; `SIGNUP_PROVISIONED` for status `provisioned` (`started`, `paid` and `trial` may change); `REGION_CLOSED` unless the region is open and serves itself (null and unknown too). It locks the signup's row (`for update`), so it waits for a running `provision_tenant` and then sees `provisioned`.
- `platform_api.sweep_region_tenants(p_region text, p_after uuid, p_lim int) returns setof uuid`: as `sweep_tenants`, only tenants with `platform.serving_region(region) = p_region`; `INVALID_LIMIT` outside 1 to 1000 and for null. Read the served region ids into an array once, then `t.region = any(…)`, so the function is not called per row.
- `platform_api.billing_notices_claim_region(p_region text, p_limit int)`: columns and rules of `billing_notices_claim`, both of its halves limited to tenants served by `p_region`. Reason: the old function claims notices of every tenant, so a deployment would claim (and after three attempts lose) reminders it may not deliver.

`3112_tenants_region_idx.sql`: `-- erp:no-transaction`, `create index concurrently tenants_region_status_idx on platform.tenants (region, status, id)`. Its own file because
`pnpm check:migrations` refuses a plain index on an existing table. Number 3111 belongs to TS7BS09.
A cut connection leaves an invalid index and every later `pnpm db:migrate` then fails on its name. docs/RUNBOOK.md describes the recovery for the two T11B indexes ("Run migrations and online steps", "Two migrations of track T11B"): add below that paragraph the same two commands for `platform.tenants_region_status_idx`, now, because this file can ship before the track's documents.

TypeScript: `regions_open(): Promise<string[]>`, `signup_set_region(signupId, region): Promise<void>`, `sweep_region_tenants(region, after, limit): Promise<string[]>`,
`billing_notices_claim_region(region, limit): Promise<BillingNotice[]>`; codes `SIGNUP_PROVISIONED`, `REGION_CLOSED`; Drizzle `regions` and `signups.region`.

`packages/db/test/regions/scratch.ts` for this and later tests that open a region (the shared test database stays with `eu` only): `regionScratch(): Promise<{ env: Env; stub: Record<string, string>; sql<T>(text, params?): Promise<T[]>; drop(): Promise<void> }>`:
a copy of the run's scratch template, `env` for `platformApi(role, env)`, `stub` the variables for `vi.stubEnv` (another package may not name them: check `db-access`), `sql` as the migrator.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS01: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Each new `platform_api` function is written as docs/HOWTO.md "How to add a definer function" says (definer, `set search_path = pg_catalog, platform, pg_temp`,
  every type schema-qualified, `revoke all … from public`, granted by name) and wired like its neighbours in: `PlatformApi` of
  packages/db/src/contract.ts, packages/db/src/platform-api.ts (codes in `CODES` and `PlatformErrorCode`), packages/db/test/client-role.extras.json,
  `SURFACE` of packages/server/test/isolation/client-functions.test.ts, `functions` of packages/server/test/isolation-inputs/platform-api.ts.
- `billing_notices_claim_region` takes no tenant id: it joins `ACROSS_TENANTS` of packages/server/test/isolation/platform-api.test.ts with a case of its own, like `billing_notices_claim`.
- The file you add may be edited only inside this step (by you and by its reviewer). After such an edit the local databases refuse
  (`MigrationChangedError`); rebuild them: `node -e "import('./tools/db/lib.mjs').then(({databases,psql})=>{for(const d of databases)psql('drop database if exists '+d+' with (force)')})"`,
  then `pnpm db:setup` and `pnpm db:migrate`. An already committed migration is never edited: a repair is a new file.
- The contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, then `pnpm contract:record`, then its
  line at the end of docs/DECISIONS.md, form `- CONTRACT <date> | file: … | sha256: … | clause: … | reason: … | review: autobuild/reports/TS7BS01.review.md`. Clause: §3, rows `regions_open()`, `signup_set_region(signup_id uuid, region text)`, `sweep_region_tenants(region text, after uuid, lim int)`, `billing_notices_claim_region(region text, lim int)`.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm db:migrate` exits 0 twice in a row; `pnpm check:migrations` exits 0; both files need nothing of a higher-numbered part or of TS6A
- `pnpm test packages/db/test/regions/functions.test.ts` proves: the seed; every result and error above; `ca` tenants in the sweep of `na`, none in `eu`'s; paging over 3 pages without a gap; closed tenants left out; a notice of a `na` tenant claimed by `na` once and never by `eu`; grants (client no table right, `42501`; nobody but the owner may run `platform.serving_region`)
- `pnpm test packages/server/test/isolation/regions.test.ts`: the first case of the track's isolation file, title `regions: …`: `signup_set_region` as `erp_client` refuses a closed region, `ca`, an unknown region, a provisioned signup and an unknown signup, and changes nothing then; `regions_open` and the table tell a client nothing else
- `pnpm test packages/db/test/security`, `pnpm test:contract packages/db/test/contract` and `pnpm kpi:k1 --gate` exit 0 (K4 runs once for all migrations of the track, in TS7BS09)
- the four rows of §3 with their record line; docs/DECISIONS.md says why the index has a file of its own and why the fourth function exists

## Out of scope

The region of the tenant row (TS7BS09), callers (TS7BS02 to TS7BS06), opening a region (TS7BS11). Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Compare `billing_notices_claim_region` line by line with its model. Can the client role learn or change more than CF-2 and CF-8 of docs/THREAT_MODEL.md admit? List docs/contracts/tenancy.md by its full path.
