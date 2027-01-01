# TS7BS03 · The host stage answers only tenants of the deployment's region

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

A request for a tenant of another region is answered `404` before anything of the tenant is read, on the client API and the portal API, and leaves one log line `region.misrouted` (Q31.43, first half; design 2.18). The second half, the refusal of the database pool, needs TS6A (TS7BS12).

## Read

- packages/server/src/middleware/host.ts, packages/server/src/portal/host.ts lines 170 to 240, packages/db/src/regions.ts
- packages/server/test/portal/host.test.ts lines 1 to 80, packages/server/test/request-path/support.ts

## Owns

- packages/server/src/regions/guard.ts (new); packages/server/src/middleware/host.ts, packages/server/src/portal/host.ts
- packages/server/test/regions/host-guard.test.ts (new); docs/DECISIONS.md

## Do not change

- packages/server/test/portal/host.test.ts, packages/server/test/handoff.test.ts, packages/server/test/tenant-domain/**

## Interfaces

- `servedHere(region: string): boolean` = `servingRegion(region) === appRegion()`; `misrouted(tenant: { id: string; region: string }): void` writes
  `region.misrouted {"tenantId":"…","tenantRegion":"ca","appRegion":"eu"}` with `console.warn`, at most once a minute per tenant and process (a map of at most 1,000 tenants, a clock that can be injected), never the hostname, the path or a query.
- Host stage (hostname, preview tenant and the staff workspace's alias) and portal host stage (portal label and custom portal name): after the `active` check, a tenant that is not `servedHere` gets the same `404 NOT_FOUND` body as an unknown host, before the tenant state, the session or usage is read. Only while `currentDbRole()` is `client`: staff code is not guarded (design 2.18).
  The resolver's cache needs no change: the check runs on its answer.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS03: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- A tenant of another region is made in a test with `createTestTenant()` and `update platform.tenants set region = 'na' where id = …` as the migrator; the deployment's region with `vi.stubEnv('APP_REGION', …)`. (Its rows still lie in `main`; TS7BS12 moves the cases that read them to a real second database.)

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/regions/host-guard.test.ts`: with `APP_REGION` unset a `na` and a `ca` tenant answer 404 on `/api/rpc/*`, `/api/auth/*`, a file route, a workflow hook and the hand-off redeem (token not spent), by hostname, preview tenant, custom domain, portal label and custom portal name; with `APP_REGION=na` the same tenants answer and an `eu` tenant does not; no usage row and no tenant query is written for a refused request; one log line a minute; the body equals an unknown host's; `app.<domain>` and `/api/health` answer in both
- `pnpm test packages/server/test/portal/host.test.ts` and `pnpm test packages/server/test/request-path packages/server/test/tenant-domain` pass
- docs/DECISIONS.md: the guard for the role `client` only, and that a North American tenant has no portal until a portal project exists there (its portal hosts answer 404 from the EU)

## Out of scope

The hand-off (TS7BS03b), `WrongRegionError` and the pools (TS7BS12), loops (TS7BS04). Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- This is tenant isolation (docs/REQUIREMENTS.md section 12). Search every way a hostname becomes a tenant (`git grep -n "resolveWorkspace\|resolve_host\|portal_domain_resolve" packages/server/src`): does each end at the guard or read nothing of the tenant?
