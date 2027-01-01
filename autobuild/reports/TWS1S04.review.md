# TWS1S04 review: Domains: the third surface

One problem found and fixed, and three missing test cases added. The rest holds.

Verify: exit 0 in 2763.6 s

That is the second full `pnpm verify` of this review (`.tmp/verify-TWS1S04-review.out`, 11:56 to 12:42 UTC): `Test Files 1857 passed | 27 skipped`, `Tests 76334 passed | 50 skipped`. No code was changed after it began.

The first full run (`.tmp/verify-TWS1S04-review.run1.out`, same code) ended with exit 1 on one test: `packages/server/test/inbox/ai/kpi.test.ts`, KINB9, a time limit of p95 8000 ms, which read 8220 ms. This file is **not** on the brief's list of tests that are red now and then.
- Run alone straight afterwards it was red twice (8027 and 8128 ms) and green once.
- A few minutes later it was green 4 of 4 with `sites/domains.ts` as the step committed it, and 4 of 4 with this review's change.
- Of the twelve earlier verify logs of steps S01 to S03b in `.tmp`, eleven read 6940 to 7916 ms, and `.tmp/verify-TWS1S01.out` was over the limit too, with 8064 ms.
- It calls nothing of this step. Neither the test nor its limit was touched.

## Found

1. **Medium, fixed: a free address could be given under a domain of the workspaces, the portals or the app.** `claimSiteSubdomain` only asked whether `SITES_DOMAIN` is a hostname. With `SITES_DOMAIN` set in production to, under or above `TENANT_DOMAIN`, `PORTAL_DOMAIN` or `APP_DOMAIN`, it gave out `acme.<that domain>`. The row stays after the setting is put right, there is no way for a person to remove a free address, and `provision_tenant` answers `SUBDOMAIN_TAKEN` for that workspace name. `sitesDomainProblem()` of S03 names exactly this fault, but nothing called it.
   - Now `claimSiteSubdomain` throws `SiteDomainMissingError` with that reason whenever `sitesDomainProblem()` is not null. Outside production nothing changes (a local stack has `sites.localhost` under `localhost`).
   - Test: "is never given in production under a domain of the app, the workspaces or the portals". It failed before the fix. One line in `docs/DECISIONS.md`.
2. **Low, tests added: three behaviours had no case.** All three already worked.
   - Taking over a name: trailing dot, upper case, the Kelvin sign for `k` (all `HOSTNAME_TAKEN`), two dots, a Cyrillic letter, an ideographic dot (`INVALID_HOSTNAME`); a name let go whose DNS still leads to us goes to the new tenant and is out of the old one's reach.
   - More expired names than one job call works on: the one left over is not activated although it verifies.
   - Failures of `DomainJobOptions.more` count as failures of the job, and one path's failures keep no other path from its turn.

Changed: `packages/server/src/sites/domains.ts`, `packages/server/test/sites/domains.test.ts` (additions only), `docs/DECISIONS.md` (one line at the end). No frozen contract file was changed by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## The brief's questions

- **Can a name be taken over?** Not one that is held or pending for somebody else, on any surface or in any spelling tried. A name let go whose DNS still leads to us can be requested and verified by another tenant. That is so on all three surfaces and older than this step; it was left as it is.
- **Have the portal's or the workspace's rules changed?** Only that names at or under `SITES_DOMAIN` are refused. Their job paths are the same code; the third path runs after them.
- **A deployment without the new variables?** An empty `SITES_DOMAIN` reserves nothing. The website path of the job makes one `site_domain_due` call for each tenant and stops there when no name is due. The website project is unavailable and never replaced by another one.

## Left as it is

- `paypal-2` and `vanyre-2` are given where `paypal` and `vanyre` are not: the brief sets this order and this rule, and the builder recorded it in `docs/DECISIONS.md`.
- Outside production (`APP_ENV=staging` without `VERCEL_ENV=production`) the new refusal does not apply, as `sitesDomainProblem` defines it.
- The surface checks that a name belongs to the site and then calls a function keyed by tenant and name. Both rows would be the same tenant's, so no tenant boundary is crossed.

## What I ran

- The files under "Done when" on the step's code before any change: 14 files, 222 tests passed.
- `packages/server/test/sites` and `isolation/sites.test.ts` after the fix: 67 passed.
- Eight deliberate faults put in one at a time and taken out again; `sites/domains.test.ts` was red for each: no filter by kind, no filter by site, no ownership check before removal, no `dropSiteHost` when the job ends a name, expired names not skipped, failures of `more` dropped, no feature check before activation, no answer for one site asked twice at once.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- A trace of what `sites/index.ts` loads: 18 files, none of `auth/`, `billing/` or `procedures/`.
- Before each full verify `erp_test` was dropped and rebuilt and `page-data-settings.test.tsx` passed alone (12 tests).

## What I read

- The brief, the builder's report, the whole diff, Q45.105 to Q45.116 of `autobuild/SPEC.md`, and where the later steps' briefs name these functions.
- Whole: `custom-domains.ts`, `sites/domains.ts`, `sites/host.ts`, `sites/index.ts`, `domain-rules.ts`, `reserved-subdomains.ts`, migration `4500_site_domains.sql`, `test/sites/domains.test.ts`. In part: `adapters/hosting.ts`, `domain.ts`, `sites/serve.ts`, `portal-rules.test.ts`, and the lines of `server-admin` that delete, export and restore domain names.
- Callers: `siteDomainRules` is called by `cron.ts` only; `audit` and `runDomainRules` by `custom-domains.ts` and `sites/domains.ts`; `HostingProject` and `hostingAvailable` by the adapter, `custom-domains.ts` and `sites/domains.ts`; the scope `site` by `domain-events.ts` and the mail. `siteDomainsOn`, `siteDomainsAvailable`, `claimSiteSubdomain` and `releaseSiteSubdomain` have no caller outside tests yet (S07, S09).

## For the chain session

- `SiteDomainMissingError` now also means "`SITES_DOMAIN` is set but unfit in production"; its message carries the reason. The step that creates a site (S07) and the procedures (S09) should treat it as a fault of the settings, not of the user.
- KINB9 has little room left on this machine; it can turn any step's full verify red.
