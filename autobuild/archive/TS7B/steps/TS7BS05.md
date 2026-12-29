# TS7BS05 · Hosting projects per region, and a workspace's address on its region's project

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

The hosting adapter can reach the hosting project of a region, and one function puts a new workspace's own address on that project (Q31.46; design 2.17). Provisioning calls it in TS7BS12. Custom domains and their re-check
need no caller change: they always run in the deployment that serves the tenant (TS7BS03, TS7BS04), and the adapter's default is that deployment's region; a test proves it.

## Read

- packages/server/src/adapters/hosting.ts (whole); packages/server/test/domains/hosting.test.ts; packages/db/src/regions.ts
- packages/server/src/custom-domains.ts lines 20 to 60 and 330 to 480 (how it calls the adapter); packages/server/src/adapters/index.ts (its hosting exports); packages/server/src/domain.ts (`refusalApplies`)

## Owns

- packages/server/src/adapters/hosting.ts and its exports in packages/server/src/adapters/index.ts; packages/server/src/regions/workspace-host.ts (new)
- packages/server/test/regions/hosting.test.ts (new); .env.example (two lines, comments of the hosting block); docs/DECISIONS.md

## Do not change

- packages/server/src/custom-domains.ts and the existing cases of packages/server/test/domains/**, custom-domains-safety.test.ts, portal/custom-host.test.ts: they pass unchanged

## Interfaces

```ts
export interface ProjectHosting { available(): boolean; add(hostname: string): Promise<DomainCheck>; check(hostname: string): Promise<DomainCheck>;
  remove(hostname: string): Promise<void>; /** Whether this project itself holds the name. */ holds(hostname: string): Promise<boolean> }
export function hostingFor(region: string, project?: HostingProject): ProjectHosting;   // region: a serving region; project 'client' by default
// packages/server/src/regions/workspace-host.ts
export async function attachWorkspaceHost(hostname: string, region: string): Promise<'wildcard' | 'attached'>;
```

- Project id: `HOSTING_PROJECT_ID_<REGION>` (upper case), for `portal` `HOSTING_PORTAL_PROJECT_ID_<REGION>`; when it is empty and the region is `appRegion()`, today's `HOSTING_PROJECT_ID` and `HOSTING_PORTAL_PROJECT_ID`. Another region without its own variable is unavailable (`HostingUnavailableError`, names of project and region) when a token is set or `refusalApplies()`; it never falls back to this deployment's project. Without a token outside production the mock answers.
- `addDomain`, `checkDomain`, `removeDomain`, `hostingAvailable` keep their signatures and answers and mean `hostingFor(appRegion(), project)`: one implementation, not two. `mockHostedDomains(project?, region?)` gets the region (default `appRegion()`); the mock refuses a name any other project or region holds, as the provider answers 409.
- `holds`: `GET` of the project's domain, 200 true, 404 false, anything else an error; the mock looks into its set.
- Every request to the provider ends after 10 s (`AbortSignal.timeout`) with an error like any other of the provider: provisioning now waits on it, and its runs for one signup share one promise.
- `attachWorkspaceHost`: when `servingRegion(region)` is the control plane's, nothing is asked (`'wildcard'`: `*.<tenant domain>` is on the EU project). Otherwise `add` on `hostingFor(servingRegion(region))`; a `HostingConflictError` is success only when that project `holds` the name (a repeated run), else it is thrown. A name the project holds but has not verified is logged once, `regions.host_unverified {"host":"…"}`, and counts as attached. It activates nothing and writes nothing.
- .env.example beside `HOSTING_PROJECT_ID`: `HOSTING_PROJECT_ID_NA=` "client (EU project) and admin, once North America is open: the North American client project, on which the address of a new North American workspace is put; the North American project itself sets HOSTING_PROJECT_ID to its own id. The admin project then needs HOSTING_API_TOKEN and HOSTING_TEAM_ID too: staff create tenants there" and `HOSTING_PORTAL_PROJECT_ID_NA=`.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS05: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/regions/hosting.test.ts` proves, with the mock: `attachWorkspaceHost` puts a `na` and a `ca` workspace on the `na` project and never on the `eu` one, `eu` asks nothing, twice is once, a name held elsewhere is a conflict; with `APP_REGION=na` a custom domain requested, re-checked and removed through `custom-domains.ts` is on the `na` project. With a stubbed `fetch`: the project id in each URL, no fallback to `HOSTING_PROJECT_ID` for another region, 409 with and without `holds`, a request that never answers ends as an error (fake timers), an unverified name logs its line, no token in an error
- `pnpm test packages/server/test/domains packages/server/test/custom-domains-safety.test.ts packages/server/test/portal/custom-host.test.ts` passes unchanged
- docs/DECISIONS.md: custom domains follow the deployment's region; no fallback to another region's project

## Out of scope

Calling it from provisioning (TS7BS12); a hosting project of any kind; whether the provider lets one name of a wildcard live on another project (docs/HUMAN_TODO.md, TS7BS19). Rule 14: the adapter exists.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Can a name of one region ever land on, or be removed from, another region's project, through an empty or mistyped variable too?
