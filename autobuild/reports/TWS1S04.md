STATUS: DONE

TWS1S04, Domains: the third surface. A site can have domains of its own on the hosting project `site`, requested, verified and rechecked as the workspace's and the portal's are, and one free address under `SITES_DOMAIN`.

Verify: exit 0 in 2589.4 s

The full `pnpm verify` started at 08:51 UTC (`.tmp/verify-TWS1S04.out`): `Test Files 1857 passed | 27 skipped`, `Tests 76330 passed | 50 skipped`, `VERIFY EXIT 0`. The last change to any file was at 08:50:49 (a comment in `custom-domains.ts`), before that start; only this report was written after it. Before the run, the local `erp_test` database was dropped and rebuilt and `apps/client/test/page-data-settings.test.tsx` passed alone (12 tests).

## Done when

1. `packages/server/test/sites/domains.test.ts`: 21 tests passed in the full verify. They cover request, record, verify, active and removed; the fourth name; a name another tenant, workspace or portal holds; names at or under each of our four domains on each of the three surfaces; the same tenant's other site; all six pairs of hosting projects; unavailable without the project's id; the free address with a taken, reserved, look-alike, empty and Arabic name, asked twice, and ten at once for one label.
2. Clock rules for a website's name, in the same file (`the job on websites' names`): expiry after 7 days with the mail, hourly check, one warning, end after 48 hours, a tenant without `sites.domains` (nothing activated, dead names let go), and the wiring into the scheduled `domain-recheck` job. In the full verify: `test/domains` (clocks 2, deactivation 4, domains 28, hosting 14, portal-rules 6), `custom-domains-safety` 22, `procedures/portal-domains` 11, `email/union` 18, `jobs/registry` 6, `money/fx-fetch` 18, all passed. Existing cases are unchanged; `hosting.test.ts` only has additions.
3. `isolation/sites.test.ts` 6, `isolation/jobs.test.ts` 57, `isolation/portal-domains.test.ts` 9, all passed. New cases: B cannot request, verify or remove A's website name, and the job run for A leaves B's names alone.
4. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `verify: ok`, and all three ran again inside the full verify. The `docs/DECISIONS.md` lines are at its end (the four of the brief and two more). The `Verify:` line is above.

The targeted run of the files named under "Done when" also passed before the full run: 14 files, 222 tests.

## What was built

- `packages/server/src/sites/domains.ts` (new): `SITE_DOMAINS_PER_SITE`, `siteDomainsOn(siteId)`, `siteDomainsAvailable`, `claimSiteSubdomain`, `releaseSiteSubdomain`, `SiteDomainMissingError`, `siteDomainRules()`; exported from `sites/index.ts`.
- `adapters/hosting.ts`: project `site` with `HOSTING_SITE_PROJECT_ID`; the mock refuses a name any other project holds.
- `custom-domains.ts`: `SITES_DOMAIN` reserved on the two existing surfaces; `audit`, `runDomainRules`, `DomainJobPath` exported; `DomainRules` and `DomainJobOptions.more`. `cron.ts` passes `siteDomainRules()`.
- `domain-events.ts`, `emails/domain-notice.tsx`, `emails/locales/en.json` (the only language): scope `site`, the mail speaks of the website address.
- `.env.example`: `HOSTING_SITE_PROJECT_ID`.
- Tests: the new file, and additions to `domains/hosting.test.ts`, `isolation/sites.test.ts` and `isolation-jobs/domains.ts`.

## For the reviewer

- Endings of a listed name pass: `paypal` is skipped, `paypal-2` is given. This is the brief's order with `isReservedSubdomain` on each label, and the rule workspace subdomains already follow. `vanyre-2` passes for the same reason. A stricter rule would be a change of that shared function or of the brief's order.
- A name whose DNS still points at us after its owner let it go can be requested and verified by another tenant. The workspace and portal surfaces behave the same, since all tenants share the CNAME target; this step does not change it.
- `siteDomainsOn` checks that a name belongs to the site before it activates or removes it, then calls a platform function keyed by tenant and name. A move of that name between two sites of the same tenant inside that window is not guarded.

Deviations:
- `siteDomainRules()` returns a list of `DomainRules` (one entry), so `cron.ts` passes it as `more` unchanged. It takes an optional `{ hosting }` seam for tests.
- `claimSiteSubdomain` and `releaseSiteSubdomain` write no audit row, as their signatures take no actor (DECISIONS).
- After the label, `-2` to `-5` and random endings, a label whose every ending is reserved (a part such as `admin` or `login`) falls back to `site-<random>`.

Skipped: none. The live hosting setup for the third project is already in `docs/HUMAN_TODO.md` 12.TWS1-1 and 12.TWS1-2.

UI deferred: nothing; the step has no screen of its own.

Used: the existing domain code (`requestDomainOn`, `verifyDomainOn`, `removeDomainOn`, `listDomainsOn`, `runDomainRules`, `recheckPendingDomains`, `audit`), the hosting adapter, `platform_api.site_domain_*` (S01), `sitesDomain` and `dropSiteHost` (S03), `isReservedSubdomain` of `@erp/db`, and the existing domain notice mail. No package was added or searched for: the label rule is small glue following `suggestSubdomain`, and nothing was copied from outside.

For the chain session:
- The step that creates a site should call `claimSiteSubdomain(tenantId, siteId, name)` after it has checked the site is the tenant's, record the audit itself, and call `releaseSiteSubdomain` if the creation fails.
- The domain procedures (S09) use `siteDomainsOn(siteId)` with the four `...On` functions, must check the site is the tenant's and the feature `sites.domains`, and map `TOO_MANY_DOMAINS` (3 per site). `siteDomainsAvailable()` says whether the hosting project is configured.
- `HostingProject` now has `'site'`: code that lists the projects must include it.
- Workspace and portal domains at or under `SITES_DOMAIN` are now refused. With it unset, nothing changes.
