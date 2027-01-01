# TWS1S03 · Host, switch and order: which site is asked for, and may it be shown

## Outcome

From a hostname and nothing else the server knows which site is meant, whether it may be shown and with which version, each answer kept for a fixed short time. Other tracks can ask whether an address is one of our sites.

## Read

- autobuild/SPEC.md, Q45.106, Q45.107, Q45.114, Q45.115, Q45.116
- packages/server/src/portal/host.ts, portal/domain.ts, portal/state.ts lines 145 to 200 (the pattern of resolver, cache, drop, settings check and gate), packages/server/src/domain.ts, packages/server/src/middleware/cache.ts, runtime.ts, allowance.ts
- packages/server/test/portal/host.test.ts, packages/server/test/portal/custom-host.test.ts (test style)
- packages/db/migrations/tenant/4502_sites.sql to 4508_site_flags.sql; `site_host`, `site_switch` in packages/db/src/contract.ts

## Owns

- packages/server/src/sites/host.ts, serve.ts, index.ts (new); packages/server/package.json (the export `"./sites": "./src/sites/index.ts"`)
- packages/server/src/middleware/runtime.ts: only the optional time of item 4
- .dependency-cruiser.cjs: the rule `sites-no-member-path`; .env.example: `SITES_DOMAIN`; .env.test if a test needs it
- packages/server/test/sites/host.test.ts, gate.test.ts; packages/server/test/isolation/sites.test.ts (new); docs/DECISIONS.md (end)

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Use nothing of the tracks TWS7 and TWS18: they are not merged yet. `SiteRef` is written here with the shape TWS18 also has; after the merge a type test proves both the same (S06).

```ts
// host.ts
export interface SiteRef { tenantId: string; siteId: string; host: string }          // host: lower case, no port
export interface SiteHost { site: SiteRef; kind: 'subdomain' | 'custom'; mainHost: string; freeHost: string | null; tenantStatus: string }
export function sitesDomain(): string;                    // SITES_DOMAIN, lower case, no port; '' when unset
export function sitesDomainProblem(): string | null;      // always: missing, no hostname; only where refusalApplies(): equal to, under or above APP_DOMAIN, TENANT_DOMAIN or PORTAL_DOMAIN
export function resolveSiteHost(hostname: string): Promise<SiteHost | null>;          // kept 30 s; only found names are kept
export function dropSiteHost(hostname: string): void;                                 // as dropPortalDomain
export function isOwnSite(hostname: string): Promise<boolean>;                        // at or under SITES_DOMAIN, else an active name of any tenant
export function isActiveSiteAddress(tenantId: string, hostname: string): Promise<boolean>; // an active name of this active tenant
// serve.ts
export interface OpenSite extends SiteRef { kind: 'subdomain' | 'custom'; mainHost: string; mode: 'open' | 'presentation'; features: ReadonlySet<string>; status: 'new' | 'live' | 'paused' }
export interface LiveSite extends OpenSite { status: 'live'; versionId: string; approvalId: string; sha256: string }
export type GateAnswer<S> = { answer: 'unknown' } | { answer: 'off'; why: 'switch' | 'feature' | 'shut' | 'closed' | 'paused' | 'stopped' | 'new' | 'no_version' } | { answer: 'open'; site: S };
export function createSiteGate(deps?: { now?: () => number; resolver?: SiteHostResolver }): { open(hostname: string): Promise<GateAnswer<OpenSite>>; live(hostname: string): Promise<GateAnswer<LiveSite>> };
export function siteMode(site: OpenSite): 'open' | 'presentation';
```

1. **Host.** `site_host` is asked for a well-formed hostname only (`isHostname`), so nonsense costs no database call. Unlike `customPortalNameOf` it does **not** refuse names at or under `appDomain()`: on a local stack `APP_DOMAIN` is `localhost:3000` and `SITES_DOMAIN` `sites.localhost:3103`. A test preview name (`__tenant`, `x-tenant`) never counts here. The tenant comes from the host and from nothing else in the request.
2. **The order**: host, switch (kept 10 s), feature `sites.core`, on a host of kind `custom` also `sites.domains` as portal/state.ts does (both `why: 'feature'`), billing stage (`shut` and a closed tenant are off; `restricted` is open with mode `presentation`), the site's status, the version. `open` ends after the status and refuses only `stopped`: a private preview of a `new` or `paused` site must work. `live` also refuses `new` and `paused` and reads the version. `mainHost` is the own domain only while the tenant has `sites.domains`, else `freeHost`, else the asked host itself, so that nobody is sent on to a name that is off.
3. **The live version** is read joined, in one statement: `sites.live_approval_id` to its `yes` of the same site, to its version with an equal `sha256`, with no `withdrawn` as late or later; else `no_version`. Kept 10 s by tenant and site. The document is not read here.
4. **Features and limits** through `runtimeReaderWith`, which gets an optional last argument for its time (default `RUNTIME_TTL_MS`, unchanged for every other caller); this gate passes 20 s. "Off" has to be seen everywhere within 90 s, the network keeps a page 60 s, so 30 s here would leave nothing over. The switch and the pointer are kept 10 s. The host stays at 30 s as the spec says: what switches off (switch, feature, stage, closed, pause, stop) is never read from the kept host row; a closed tenant is taken from the runtime, not from `tenantStatus`. Right after the runtime is read and before the first transaction of the tenant, `setTenantWorkLimit(tenantId, tenantWorkSettingsOf(runtime?.limits ?? {}))`, as `portalStateStage`. A read-only policy with `readonly_features` would take `sites.core` away in `restricted`, though such a site is to be served: apply `applyTrial`, then `applyReadOnly` with every key that begins with `sites.` added to the exempt ones.
5. **An error is not an off.** A database that does not answer throws; the caller answers 5xx, so that the network goes on showing the old page. `why` is for logs and tests, never for the visitor. `isOwnSite` throws too: its caller then does not crawl.
6. Nowhere in packages/server/src write a member `stage: 'open'` or `stage: 'host'`: packages/server/test/network/harden.test.ts takes it for a route of the member API and is red. (The database limits of the site app are S03b.)
7. **`sites-no-member-path`**: `packages/server/src/sites/` imports nothing of `packages/server/src/(auth|billing|procedures)/`, as `portal-no-member-path`.

## Done when

- `pnpm test packages/server/test/sites/host.test.ts` passes: found, unknown, pending, closed; a port, a trailing dot, upper case; a workspace's and a portal's name are no site; a removed name after `dropSiteHost`, also when a read was under way; random names keep nothing; `isActiveSiteAddress` of another tenant, of a pending name, of a closed tenant is false; every `sitesDomainProblem`, in production and not; `APP_DOMAIN=localhost:3000` with `SITES_DOMAIN=sites.localhost:3103` has no problem and `<name>.sites.localhost` resolves.
- `pnpm test packages/server/test/sites/gate.test.ts` passes: with a false clock each "off" in the given order, each taking effect within its time and not before it is asked again; `restricted`, with and without a read-only policy, is `presentation`; a pointer planted by the migrator to an approval that is no yes, has another hash or was withdrawn is `no_version`; an own domain without `sites.domains` is off, and the main address is then the free one; a tenant at its cap of database work waits as in the portal; the feature is asked again after 20 s and not before; a database error throws and is not kept.
- `pnpm test packages/server/test/isolation/sites.test.ts` passes: A's host gives A's site only, also with B's ids planted wherever A can write, and with `x-tenant` and `__tenant` sent.
- `pnpm test packages/server/test/portal packages/server/test/billing-stage/state-rules.test.ts packages/server/test/billing-stage/states.test.ts packages/server/test/front-door packages/server/test/network/harden.test.ts` passes unchanged: nobody else's kept time moved.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- `isActiveSiteAddress(tenantId, hostname)` is exported beside `isOwnSite`, because the payments of tenants (TWS9) ask for a tenant's own address; the line that puts it into `tenant-payments/seams.ts` is written by whichever of the two tracks is merged second.
- a private preview passes host, switch, feature, stage and "not stopped", not "live": else a new site could never be looked at.
- feature and stage are kept 20 s in the site app and not 30 s, so that an "off" plus the network's 60 s stays under 90 s; the host is kept 30 s and decides no "off" but a removed name.
- an own domain of a website needs `sites.domains` at every request, as the portal's; the free address goes on.

## For the reviewer

You did not see the work and try to break it. Look for a request that reaches another tenant's site, for an answer kept under a key that lacks something it depends on, and for an "off" that turns into an old page or an error. Add up the kept times of every "off" with the network's 60 s: is each under 90? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S03.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S03.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S03.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S03: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The database limits (S03b), pages, headers, routes (S08a1, S08a2, S08b), domains and hosting (S04), previews (S07). TWS9's file is not touched.
