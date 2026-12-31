# TS7BS06 · Signing up in a region

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

`signup.regions` tells the signup page which regions are open, `signup.start` takes a region and stores it on the signup before anything is paid, and staff can create a tenant in a region (Q31.45; design 2.16, 4.4). While only `eu` is open nobody notices.
The radio group on the signup page is deferred (owner, 9 December 2026; its line is in autobuild/UI_DEFERRED.md already).

## Read

- packages/api-contract/src/contract/signup.ts; packages/server/src/procedures/signup.ts lines 40 to 240; packages/server-admin/src/procedures/tenants.ts lines 292 to 356; packages/api-contract-admin/src/contract.ts lines 196 to 206
- `regions_open`, `signup_set_region` in packages/db/src/platform-api.ts; packages/db/test/regions/scratch.ts
- packages/server/test/signup/support.ts and signup.test.ts lines 1 to 90; packages/server/test/isolation-inputs/signup.ts; packages/server-admin/test/tenants/tenants.test.ts lines 1 to 80; docs/HOWTO.md "Set `effect` on a new procedure"

## Owns

- the four source files above; packages/server/src/regions/offered.ts (new), packages/server/src/index.ts (one line); packages/i18n/locales/en.json (new keys) and ar-XB.json (by `pnpm i18n:test-language`); packages/server/test/isolation-inputs/signup.ts
- packages/server/test/signup/region.test.ts, packages/server-admin/test/tenants/region.test.ts (new); packages/server/test/isolation/regions.test.ts (one case); packages/server/test/billing-stage/matrix.test.ts: `'signup.regions'` in the list of "app-scope procedures", nothing else; docs/DECISIONS.md

## Do not change

- apps/** (no screen), packages/*/test/contract/**, the existing files of packages/server/test/signup/**

## Interfaces

- `signup.regions`: `procedure({ feature: 'core', scope: 'app', effect: 'read' })`, no input, output `{ regions: { id: string; default: boolean }[] }`: `regions_open()` in its order, `default` for `CONTROL_PLANE_REGION`. For a signed-in user, as `signup.start`; ids only.
- An open region whose hosting project this process cannot use (`hostingFor(region).available()` is false, TS7BS05) counts as closed here, in `signup.start` and in `tenants.create`, with one log line `regions.hosting_missing` per process and region: nobody pays for a workspace no address can reach. `eu` is never left out. One helper for the three: `regionsOffered(api)` in packages/server/src/regions/offered.ts, exported from `@erp/server` (packages/server/src/index.ts, one line).
- `signup.start` gets `region: z.string().trim().toLowerCase().max(8).optional()`. Absent: `eu`, no further call. Given and not among the offered regions: `VALIDATION` with `{ path: 'region', code: 'region_closed' }` among the other issues, before a signup row exists. After `signup_create` and before the funnel event, the offer, the code and the Checkout: `signup_set_region` when it is not `eu`;
  its `REGION_CLOSED` (closed in between) is the same `VALIDATION`; any other failure fails the call, so nobody pays for a workspace in the wrong region.
- `tenants.create` (staff) gets `region: z.string().optional()`, same rule and code; `signup_set_region` runs as `admin` between `signup_create_staff` and `provision`.
- Catalog, namespace `auth` or `shell`, whichever holds `signup` today: `signup.region.title` "Where your data is stored", `signup.region.hint` "This cannot be changed here later.", `signup.region.closed` "New workspaces cannot be created in this region.", `regions.name.eu` "European Union", `regions.name.na` "North America", `regions.name.ca` "Canada". The procedures answer ids and codes, never these texts.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS06: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Tests that open `na` use `regionScratch()` (its `stub` through `vi.stubEnv`); the shared test database stays with `eu` only.
- Up to TS7BS09 a paid signup is still placed in the EU whatever its region says: assert the stored region, not a placement (staff creation with `na` too: TS7BS09 changes where it lands, and owns that assertion then).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/signup/region.test.ts`: one and two open regions; an open region without a hosting project; region absent, `eu`, `na`, closed, unknown, `ca`, upper case; a region that closes between the two calls; no signup row and no Checkout after a refusal; the stored region; a card-less trial with `na`; signed out refused
- `pnpm test packages/server-admin/test/tenants/region.test.ts`: staff with `na` open, closed, absent; a refusal leaves no signup and no user behind
- `pnpm test packages/server/test/signup/signup.test.ts packages/server/test/signup/trial-cardless.test.ts packages/server/test/billing-stage/matrix.test.ts` and `pnpm test packages/i18n/test` pass
- `pnpm test packages/server/test/isolation/regions.test.ts`, with a new case `regions: …`: `signup.regions` names only open regions, `signup.start` with a closed one is `VALIDATION` and leaves no signup
- `pnpm kpi:k1 --gate` exits 0 with `signup.regions` covered
- docs/DECISIONS.md: when the region is stored, and that a refusal comes before the signup row

## Out of scope

Placement (TS7BS09), provisioning (TS7BS12), any screen. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- In matrix.test.ts one name was added and nothing else changed.
- Is there any way to a Checkout or a trial whose signup does not carry the chosen region? Does an old client that sends no region behave exactly as before?
