# TWS1S04 · Domains: the third surface

## Outcome

A site can have own domains, proven by a DNS record and checked every hour exactly as the workspace's and the portal's are, on a hosting project of its own; and each site can get one free address under `SITES_DOMAIN`. No surface hands out a name that belongs to another one or to us.

## Read

- autobuild/SPEC.md, Q45.105
- packages/server/src/custom-domains.ts (whole), packages/server/src/domain-events.ts, packages/server/src/adapters/hosting.ts (whole), packages/server/src/emails/domain-notice.tsx, packages/server/src/emails/index.ts near line 186
- packages/server/src/sites/host.ts (S03: `sitesDomain`, `dropSiteHost`); `site_domain_*` in packages/db/src/contract.ts (S01); packages/db/src/reserved-subdomains.ts
- packages/server/test/domains/portal-rules.test.ts, packages/server/test/domains/hosting.test.ts, packages/server/test/procedures/portal-domains.test.ts, packages/server/test/isolation-jobs/domains.ts (the cases to repeat)

## Owns

- packages/server/src/sites/domains.ts (new), index.ts (its exports); packages/server/src/custom-domains.ts: only the reserved names, the exports of item 5 and the option of the job; packages/server/src/cron.ts (one line); packages/server/src/domain-events.ts; packages/server/src/adapters/hosting.ts
- packages/server/src/emails/domain-notice.tsx, emails/index.ts and the catalog entries of that mail in every language it has
- packages/server/test/sites/domains.test.ts (new), packages/server/test/domains/hosting.test.ts (the new variable among its `KEYS`, the cases of the third project), packages/server/test/isolation-jobs/domains.ts, packages/server/test/isolation/sites.test.ts (append)
- .env.example: `HOSTING_SITE_PROJECT_ID`; docs/DECISIONS.md (end)
- S04 and S05 both add to `packages/server/src/sites/index.ts` and `packages/server/test/isolation/sites.test.ts`: they run one after the other, the second keeps what the first wrote.

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

1. **Hosting project `site`.** `HostingProject` becomes `'client' | 'portal' | 'site'`; its id is `HOSTING_SITE_PROJECT_ID` and never another project's in its place: without it, in production or with `HOSTING_API_TOKEN` set, the project is unavailable (`HostingUnavailableError`), as the portal's. `otherProject` counts on two projects: from now on a name held by **any** other project is refused, in the mock too.
2. **`sites/domains.ts`**

```ts
export const SITE_DOMAINS_PER_SITE = 3;
export function siteDomainsOn(siteId: string): DomainSurface;   // project 'site', feature 'sites.domains', object 'site_domain', actions site.domain.request | site.domain.activate
export const siteDomainsAvailable: () => boolean;               // as portalDomainsAvailable
export function claimSiteSubdomain(tenantId: string, siteId: string, wanted: string): Promise<string>; // gives the hostname
export function releaseSiteSubdomain(tenantId: string, siteId: string): Promise<void>;
```

   `requestDomainOn`, `verifyDomainOn`, `removeDomainOn`, `listDomainsOn` work with `siteDomainsOn(siteId)` unchanged. The surface lists the `custom` names of this one site only: a name of another site of the same tenant and the free subdomain are not found, so the free address cannot be removed by it. `afterRemove`: the audit row `site.domain.remove`, then `dropSiteHost`.
3. **`claimSiteSubdomain`** makes a label of `wanted` (lower case a to z, digits, single hyphens, 3 to 40 characters, `site` when fewer than 3 are left). Take marks away before anything becomes a hyphen: `normalize('NFKD')`, then `replace(/\p{M}+/gu, '')`, then the hyphen rule, so that "Müller" is `muller` and not `mu-ller`. `suggestSubdomain` in apps/client/src/views/signup/rules.ts is the pattern to read, not to import (it lies in the browser app and has that fault). It refuses reserved and look-alike names with `isReservedSubdomain`, then tries the label, then `-2` to `-5`, then a short random ending, each by `site_domain_request(…, 'subdomain')`, and gives the first that is free. A reserved label goes to the next try, never to an error the caller must handle. Asked again for the same site it gives the name the site already has. The wildcard of `SITES_DOMAIN` is on the hosting project already, so the hosting is not asked. Without `SITES_DOMAIN`: `SiteDomainMissingError`.
4. **`reserved()` of all three surfaces** also names `sitesDomain()`; `SITE` names app, tenant and portal domain as well. An empty `SITES_DOMAIN` reserves nothing.
5. **The job** `domain-recheck` has a path written out for each surface. The third lies in `sites/domains.ts`; `custom-domains.ts` imports nothing of it (that would be a circle): `DomainJobOptions` gets `more?: readonly DomainRules[]`, functions `(tenantId, now) => Promise<unknown[]>` that run after the two others and whose failures count like theirs, and packages/server/src/cron.ts passes `siteDomainRules()`. `custom-domains.ts` exports what the third needs (`DomainJobPath`, `runDomainRules`, `audit`): no second copy of the audit function or of the clocks. The path: `site_domain_due`, `site_domain_check_record`, `site_domain_deactivate`, actions `site.domain.expire|warn|deactivate`, event scope `site`, `dropSiteHost` when a name ends, then the activation of pending names that verify, each with its own site.
   **A tenant without `sites.domains`**: the portal's path skips it, and its names stay unchecked and taken for ever. Here the clocks run for every tenant that has a name: a pending name still ends after 7 days, an active one whose DNS no longer leads to us after 48 hours, with the warning. Only the activation needs the feature; it asks for `tenant_runtime` only when a name is pending.
   `DomainEventScope` becomes `'portal' | 'site'`; the mail then speaks of the website's address, with text from the catalog.

## Done when

- `pnpm test packages/server/test/sites/domains.test.ts` passes: request, record, verify, active, removed; the fourth name; a name another tenant, a workspace or a portal holds; a name at or under each of our four domains, on each of the three surfaces; a name of the same tenant's other site; a name the hosting holds in another project, for all pairs; unavailable without the project's id; the free subdomain with a taken, a reserved, a look-alike, an empty and an Arabic company name, asked twice, and by ten at once for one label.
- The clock rules (expiry after 7 days, hourly check, first failure warns once, end after 48 hours) are proven for a website's name as portal-rules.test.ts does for the portal's, with the mail, and for a tenant whose `sites.domains` was taken away: nothing is activated, a dead name is let go; `pnpm test packages/server/test/domains packages/server/test/custom-domains-safety.test.ts packages/server/test/procedures/portal-domains.test.ts packages/server/test/email/union.test.ts packages/server/test/jobs/registry.test.ts packages/server/test/money/fx-fetch.test.ts` passes unchanged but for additions. portal-rules.test.ts counts the platform calls of the portal's path: yours go through its own `platformApi()`, not through `portalPlatform`. union.test.ts lists the files that send platform mail: the notice stays in `domain-events.ts`.
- `pnpm test packages/server/test/isolation/sites.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/portal-domains.test.ts` passes: B cannot request, verify or remove A's website name, and the job run for A leaves B's names alone.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the spec says the recheck job works for any surface; it has one written path for each. The third is handed to the job by `cron.ts`, so that `custom-domains.ts` knows nothing of websites.
- the clocks of a website's names run without `sites.domains` too, unlike the portal's: a name must not stay taken because a feature was switched off.
- a surface knows no site, so the third one is made for one site: `siteDomainsOn(siteId)` in the place of a constant `SITE_DOMAINS`.
- a site's free address cannot be removed; it goes with the site's tenant.

## For the reviewer

You did not see the work and try to break it. Take over a name: one that was let go, one pending for somebody else, one whose DNS still points to us, one with a trailing dot, upper case or an international spelling. Can the portal's or the workspace's rules have changed for anybody? Does a deployment without the new variables behave as before? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S04.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S04.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S04.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S04: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Procedures (S09), creating a site (S07), DNS or the hosting account (docs/HUMAN_TODO.md 12.TWS1-1 and 12.TWS1-2, already written).
