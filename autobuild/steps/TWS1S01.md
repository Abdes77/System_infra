# TWS1S01 · Platform tables and functions: a name on one surface only

## Outcome

The platform database knows the addresses of the tenants' websites (`platform.site_domains`) and one switch for all of them (`platform.site_switch`), reached only through `platform_api` functions. One hostname is a workspace, a portal or a website, never two of them, also when requests for it run at the same time. The three feature keys of the track exist and are off.

## Read

- autobuild/SPEC.md, Q45.101 and "Frozen clauses changed"
- packages/db/migrations/platform/2002_portal_domains.sql (the pattern, whole), 2004_portal_domains_provision_merge.sql (the newest body of `provision_tenant`)
- docs/HOWTO.md: "How to add a definer function", "Add a migration", "Add a feature key", "Add a table that names a tenant outside schema tenant", "How to change a frozen contract"
- `git grep -l portal_domain -- packages tools docs/contracts`: the files that name the portal's functions; yours are added at the same places

## Owns

- packages/db/migrations/platform/4500_site_domains.sql, 4501_site_switch.sql
- packages/db/src/contract.ts, platform-api.ts, schema/platform.ts (additions); packages/config/src/features.ts (three entries)
- packages/db/test/site-domains.test.ts (new), packages/db/test/client-role.extras.json
- packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, packages/server/test/isolation/world.ts
- packages/api-contract/test/contract.test.ts (its ordered list of feature keys and the title), packages/server/src/testing.ts and packages/server/test/billing/support.ts (the keys a test plan leaves out)
- packages/server-admin/src/restore/outside.ts, src/procedures/export.ts, src/procedures/delete.ts and their tests
- docs/contracts/tenancy.md section 3, tools/contract-frozen.json, docs/DECISIONS.md (end)

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

1. **`platform.site_domains`**: `hostname` text primary key (lower case), `tenant_id` uuid references `platform.tenants`, `site_id` uuid, `kind` (`subdomain`, `custom`), `status` (`pending`, `active`), `requested_at` default now(), `verified_at`, `checked_at`, `failing_since`. Index on `tenant_id`; at most one `subdomain` row for each site (partial unique index).
2. **`platform.site_switch`**: one row (a key that can hold only one value), `"on"` boolean, `changed_at`, `changed_by` uuid null; inserted with `true`. `erp_admin` changes it through its table rights (track TWS12); `erp_client` has no right on either table.
3. **Functions**, each written as its portal twin (security definer, `set search_path = pg_catalog, platform, pg_temp`, every type qualified, no backslash, revoked from public, granted by name to `erp_client, erp_admin`, never overloaded):

| Function | Does |
| --- | --- |
| `site_domain_list(p_tenant_id)` | every name of the tenant's sites: `hostname, site_id, kind, status, requested_at, verified_at, checked_at, failing_since`, oldest first |
| `site_domain_request(p_tenant_id, p_site_id, p_hostname, p_kind)` | takes the lock on the hostname first, then the tenant row `for no key update`; adds the name and answers the list. `custom`: `pending`, at most 3 for one site (`TOO_MANY_DOMAINS`). `subdomain`: `active` at once with `verified_at`, one for each site (`TOO_MANY_DOMAINS`), its first label not refused by `platform.subdomain_reserved` (`RESERVED_HOSTNAME`). Errors and their order as `portal_domain_request` |
| `site_domain_activate`, `site_domain_check_record`, `site_domain_deactivate` | as their portal twins, for the tenant's own name only (`DOMAIN_NOT_FOUND`); `activate` answers the list |
| `site_domain_due(p_tenant_id)` | as `portal_domain_due`, `custom` names only: a subdomain is ours and is never checked |
| `site_host(p_hostname)` | for an `active` name: `tenant_id, site_id, tenant_status, kind, main_hostname, free_hostname`: `main_hostname` is the site's active `custom` name verified first, else the hostname itself; `free_hostname` is its active `subdomain` name, else null. No row for a pending or unknown name; a closed tenant is answered as closed |
| `site_switch()` | `is_on, changed_at`; no row in the table counts as off |

4. **One name, one surface.** `domain_request`, `portal_domain_request` and `provision_tenant` are re-created in 4500 from their **newest** bodies (find them: a migration later than 2002 or 2004 may exist by now), unchanged but for one check: a hostname that `platform.site_domains` holds is refused, with `HOSTNAME_TAKEN`, in `provision_tenant` with `SUBDOMAIN_TAKEN`. `site_domain_request` refuses with `HOSTNAME_TAKEN` what any of the three tables holds. All four take the lock `pg_advisory_xact_lock(hashtextextended('platform.hostname:' || p_hostname, 0))` before they read a domain table.
5. **`PlatformApi`** gets `site_domain_list(tenantId)`, `site_domain_request(tenantId, siteId, hostname, kind)`, `site_domain_activate`, `site_domain_check_record`, `site_domain_deactivate`, `site_domain_due`, `site_host(hostname): Promise<SiteHostRow | null>`, `site_switch(): Promise<{ on: boolean; changedAt: Date }>`, and the types `SiteDomain` (a `ListedDomain` with `siteId` and `kind`) and `SiteHostRow`. The calls that change a name count with `noteHostChange` as the portal's do.
6. **Feature keys** `sites.core` (websites at all), `sites.domains` (own domains of a website), `sites.edit` (saving a version by hand); each description ends "off unless granted". No plan gets them. Three places pin the list of keys and are red without a change: `contract.test.ts` of @erp/api-contract lists every key in order (yours at the end, the title too); `TENANT_FEATURES` in packages/server/src/testing.ts and the filter in test/billing/support.ts hold every key that is not excluded, so both get `!key.startsWith('sites.')` and their comment a word on it. Without that every test plan would have websites on.
7. The rows of a tenant are in the staff export and gone after its deletion; `RESTORE_OUTSIDE` says `keep` with its reason. In packages/server/test/isolation/world.ts tenant B gets a seeded, active website name, and `fingerprint` reads `platform.site_domains` beside `platform.portal_domains`: without it no isolation case sees a change of B's names.
8. **docs/contracts/tenancy.md section 3**: one line for each new function; the lines of `provision_tenant` and of the two requests and the paragraph after the table say that websites count too. Then `pnpm contract:record`; the printed line, filled in (clause "section 3", reason "one name could otherwise lead to a workspace and to a public website; standing consent of the owner", review `autobuild/reports/TWS1S01.review.md`), at the end of docs/DECISIONS.md.

## Done when

- `pnpm test packages/db/test/site-domains.test.ts packages/db/test/portal-domains.test.ts packages/db/test/security packages/db/test/platform packages/db/test/domain-safety.test.ts packages/db/test/reserved-subdomains.test.ts packages/db/test/write-path/exports.test.ts` passes. The new file has cases for every line of the table; for each ordered pair of the three surfaces "held there, refused here"; for `provision_tenant` against a website's name; for 20 rounds of three requests for one name at once, one on each surface, leaving exactly one row; for the fourth custom name and the second subdomain; for `site_switch()` without a row; for a tenant's id with another tenant's name in every function: nothing changes.
- `pnpm test packages/db/test/contract packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts` passes, with a case for each new function.
- `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/custom-domains-safety.test.ts packages/server/test/domains packages/server/test/signup/founder.test.ts packages/server/test/isolation/portal-domains.test.ts` passes.
- `pnpm test packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete` passes, with a tenant that has website names, and a neighbour that keeps its own.
- `pnpm db:migrate` twice on the development database: the second run applies nothing; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- docs/DECISIONS.md has the record line and the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the spec names `site_domain_list|request|activate|deactivate` and `site_host`; `site_domain_check_record` and `site_domain_due` are added, because the hourly check needs them for each surface.
- `provision_tenant` makes hostnames too and refuses a website's name as well.
- `site_host` also answers `kind`, `main_hostname` and `free_hostname`, so that one read says which headers and which main address a page has, also for a tenant whose `sites.domains` was taken away.

## For the reviewer

**Which changes are the step's:** `git diff 5ea34bf39 b5b3ece3b`, and the conflict resolutions of the merge `419a5858e` (`git show 419a5858e`). The range your prompt names also holds three merges of the bundle and of a repair of main, which are not this step's work. Review the code as it stands now.

You did not see the work and try to break it. Look first at two things at once: a request, a `provision_tenant` and an activation for one name; a name let go and taken by another tenant in between. Compare the re-created bodies with their newest predecessors line by line. **Your report lists each changed frozen file by its full path: `docs/contracts/tenancy.md`**, and any other the diff holds (`node -p "JSON.stringify(Object.keys(require('./tools/contract-frozen.json').files),null,1)"` lists them). When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S01.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S01.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S01.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S01: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Resolving a host in the server and its cache (S03), the surface and the hosting project (S04), staff procedures for the switch (TWS12).
