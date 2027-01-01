STATUS: DONE

TWS1S12 "Attacks and hardening of the website server". Commits: 26e8f8cf9c, 1dd6d6cbfa (review), 166b0a16d3 (`siteDomains` without the feature). Four small holes were found and repaired, the three points of health.ts are done, and three findings are open (TWS1-F4 to F6). Their details went to the main session, for this repository is public.

## Questions

"Tried" is a case that ran and asserts the safe result. A is `packages/server/test/sites/attacks.test.ts`, D is `packages/db/test/sites-attacks.test.ts`; other files are older cases that ran green in this step too. "Read" was only read.

| Question | Tried or read | Found | Repaired where |
| --- | --- | --- | --- |
| 1 host to tenant | tried (A, D): 5 good and 30 odd hosts over a socket, two hosts, 11 other headers, a query, an absolute address, a name let go and taken by another company with its old link, a signup with a region and a held name. Tried by `packages/server/test/sites/region.test.ts`: a tenant of another region | no way to another tenant; a host the URL parser refuses was a 500 that was reported | `health.ts` (`hasAddress`): 400 |
| 2 a name on two surfaces | tried (D): 9 other spellings at 4 functions, an old activation after each other surface took the name, all four writers at once for 10 rounds. Tried by `packages/db/test/site-domains.test.ts`: order and single functions. The job: older cases, only read here | nothing | - |
| 3 the triggers behind the yes | tried (D) as `erp_client` and as `erp_admin`: 11 ways (among them insert, on conflict, merge, a savepoint, one statement, triggers off, another role), a yes dated ahead, two at once for 10 rounds each, the list of functions that run as the owner, the way of a restore. Tried (A): a pointer planted past the triggers shows nothing | no yes can be planted | - |
| 4 who may say yes | tried (A): staff, a job and a role in the store, a role taken, a member removed, the same person as a member of another company, two tabs; also for `back` and `resume`. Tried by `packages/server/test/procedures/sites.test.ts`: support, a role preview, an API key, a workflow step, the portal, the assistant, a viewer | `goBack` and `resumeSite` left the question for a person to the procedure alone | `store.ts` (`onlyAPerson`) |
| 5 the private link | tried (A): 10 altered links, other hosts, flagged since, audit rows and events, the limits, a restore. Tried by `headers.test.ts` and `preview.test.ts` beside it: expired, logs, reports, `Referer`, the network's cache | no limit of requests for a private link and for a style sheet | `preview-pages.ts`, `routes.ts`: 600 a minute for an address at a site |
| 6 what a kept answer depends on | tried (A): 18 visits with other headers and queries, `HEAD`, a 404 before the first website of a name, pictures by 10 wrong addresses, a draft's picture and style. Tried by `keep.test.ts`, `order.test.ts`, `shown-pictures.test.ts`: errors, two tenants alike, the 21st version, withdrawn and flagged | nothing | - |
| 7 `lockExempt` and the staff's setting | tried (A): `keep` for a company that does not pay, closed, opened again; the payment's question meanwhile. Tried by `packages/server/test/procedures/settings-module.test.ts`: list, get, set, reset. Export and the deleted company: only read | nothing | - |
| 8 the app's own list | tried (A): the six routes, 10 addresses of the product with 7 methods, the five secrets, odd names at `isOwnSite` and `isActiveSiteAddress`, both writings of a yes that holds over 40 made-up histories, the payments' question | nothing that opens the app | - |
| 9 personal data | tried (A): a marked value in the path, the query, the body, the host and 7 headers of 9 addresses, and with an error of ours; searched for in logs, reports, audit rows and events | nothing | - |
| 10 the stand-in of the look | tried (A): 11 environments that are refused, 3 that are taken | a missing or mistyped `APP_ENV` let it in | `stand-in.ts` (`standInAllowed`), `register.ts` |

Seen to fail before the repair: the unreadable host, `goBack` by a job, the limit of a private link, the stand-in with an empty `APP_ENV`, and the two new cases of the clock and of the eight names in `health.test.ts`. A case stops at its first failure, so the limit of a style sheet and `resumeSite` by a job were not seen failing by themselves.

restore_swap: closed. Migrations tenant 3811 to 3815 are in the branch; the way of TWS1S02.review.md finding 1 was tried again as `erp_admin` and as `erp_client` for all four tables and is refused at every step. The case is kept (D, question 3).
workspace_end: TUI26's. Platform migration 5990 is not in the branch; no copy was written.
Address question: tried, holds. The site is read in the caller's open transaction, nothing of it is kept, another tenant's site is unknown.
health.ts: (1) the retries and the kept finding run on `performance.now()`, starting at `Number.NEGATIVE_INFINITY`; (2) eight names more are refused, the four of the brief and the four judged with them; (3) a test holds `[ROLE_WAIT_MS, ROLE_RETRY_MS]` to `[1_000, 1_000]`. Beside them: an address the URL parser refuses is a 400.
TWS1-F2: links outlive a restore and show what they showed; the text becomes true. Tested in A and D, question 5; the line is in docs/DECISIONS.md. The comment in `packages/db/src/tenant-tables.ts` is not this step's file.

## Done when

- `pnpm test packages/server/test/sites/attacks.test.ts packages/db/test/sites-attacks.test.ts`: exit 0, 2 files, 35 passed (24 and 11). Every question has a case.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/tenant-payments/site-address.test.ts packages/server/test/settings-module packages/db/test/sites-yes.test.ts packages/db/test/site-domains.test.ts`: exit 0, 46 files, 797 passed.
- Beside them `pnpm test packages/server/test/procedures/sites.test.ts packages/server/test/procedures/site-domains.test.ts packages/server/test/procedures/settings-module.test.ts packages/runtime/test/inbox/not-loaded.test.ts`: exit 0, 4 files, 63 passed.
- `pnpm kpi:k2 --gate`: exit 0, 26541 of 26541 cases.
- `KWS_STEP=TWS1S12 node tools/kpi/sites.mjs --only KWS4,KWS6 --gate`: exit 0. It was due, for repairs touched serving and the store. KWS4: 0 of 31,833 pages without a yes in 10,000 histories. KWS6: 0 pages later than 90 s, the last after 77.4 s.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 5,169 cases.
- `grep -c '| TWS1 | TWS1S12 |' autobuild/FABLE_OWED.md`: 1; no other row changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
- For `siteDomains.list` and `.remove`, done after the lines above: the tests of site-domains, sites, portal-domains, domains, isolation (sites, portal-domains, procedures), billing-stage, assistant, request-path, api-keys and packages/api-contract: 89 files, 3,954 passed, 1 skipped, 1 failed: `packages/api-contract/test/contract.test.ts` reads docs/ARCHITECTURE.md, which has one row for each feature. The row was split; then packages/api-contract and site-domains: exit 0, 15 files, 421 passed. typecheck, lint, check and `pnpm kpi:k2 --gate` (26541 of 26541): exit 0.
- packages/api-contract is changed too, so its tests and those of its users belong to the package tests.

Package tests: exit 0

On the final code, after S11b was joined and the last point was repaired (`autobuild/handoff/TWS1/packages-S12.txt`, all packages below in one run): 88645 passed | 88 skipped (88733). The runs named next are the earlier ones on this step's own branch.

On 166b0a16d3, 1 January 2027, 04:39 to 05:51 UTC, run by the orchestrator: `pnpm test <paths> --shard <n>/6`, n = 1 to 6, one after the other, each exit 0, no `--project`, nothing red and nothing repeated: 2,695 files passed and 40 skipped by themselves, 88,572 tests passed and 88 skipped. Paths: every package and app that is or uses `@erp/server`, `@erp/server-admin`, `@erp/db` or `@erp/api-contract`: apps/ admin, client, portal, site, worker, workspace; packages/ api-contract, api-contract-admin, blocks, builder, config, db, jobs, permissions, records, regions, runtime, server, server-admin; and the tools tests that read `.env.example` (tools/backup/cli, tools/build/test/chat-bytes, tools/db/local-env). After it only the two reports changed.

`pnpm kpi:k1 --gate` again on 166b0a16d3: exit 0, 0 leaks in 5,169 cases, 387 of 387 tenant procedures covered.

Used: the limiter of the request path (`createMemoryRateLimiter`, by `route.limit`) for both limits; the rule of `packages/script-sandbox/src/env.ts` for the stand-in; `ttlCache` with its clock; `@hono/node-server` in the test as apps/site uses it. No dependency and no copied file.

For the chain session:
- `packages/db/src/tenant-tables.ts`: the comment at `site_previews` (TWS1-F2); the text was given in the final message.
- A process that sets `SITES_RISK_CHECK=stand-in` has to name `APP_ENV=development` or `test` now. The local stack, .env.e2e, the KPI runs and the tests do. The comment in `.env.example` still names only production.
- The role of a person is kept for up to 30 s in a process (permissions.md R11), for the yes too.
- TWS1-F4 to F6: what they are and whose they are went by message.
- KPI runs wrote `autobuild/kpi.json` and `docs/KPI_LOG.md` where they changed.

- TWS1's merge of main brings `requestDomainOn`, `verifyDomainOn` and `removeDomainOn` of the keeper's repairs 19. A page for the websites' names must then show the `record` of the `CONFLICT` with the reason `hostname_proof`.
- `siteDomains.list` and `.remove` answer without any feature of the websites, but `sites.list` still needs `sites.core`: a page for a workspace that lost that one too has to get the site's id another way.

Deviations: beyond the brief, by board order 1312 (2): `siteDomains.list` and `siteDomains.remove` name the feature `core` and keep the grant `customize`; `request` and `verify` keep `sites.domains`. Changed: packages/api-contract/src/contract/site-domains.ts, the header of packages/server/src/procedures/site-domains.ts, the row in docs/ARCHITECTURE.md. Proof: two cases in `packages/server/test/procedures/site-domains.test.ts`; the one older assertion that expected 404 for list and remove was changed, as that order allows. "A statement that is cancelled before the server told its parameter types": done by the main session after S11b, see the section "The statement that is cancelled early". Ways to repeat an open finding are left out on purpose. No migration 4509: no repair needed one.

Skipped: none.

## The statement that is cancelled early

Added by the main session after this branch was joined with S11b. The fear of the brief was right: with a server that goes silent before it answers the question for the parameter types, both connections to the platform and all three to a tenant's database were lost for good, also when it answered again. Repaired in `packages/db/src/platform-api.ts` (`untold`) and `packages/db/src/tenant-db.ts` (`sharingPool`, the cancel of a held statement). Case: "a server that goes silent before it told the types of the parameters costs no connection" in `packages/db/test/db-limits.test.ts`; with either repair taken out it fails ("tenantBack": 0, "platformBack": 0), with both every connection answers again after 2.7 s (tenant) and 5.0 s (platform). Also the comment at `site_previews` in `packages/db/src/tenant-tables.ts` (TWS1-F2).

## Files of the closing isolation review

From `git diff --name-only origin/main...HEAD -- apps packages`, without tests; this step adds no source file to the list, and changed those marked with *.

- apps/admin/src/routes/plans/limit-names.ts
- apps/admin/src/views/tenants/plan.tsx
- apps/site/package.json
- apps/site/server/hosted.ts
- apps/site/server/index.ts
- apps/site/server/routes/index.ts
- apps/site/tsconfig.json
- apps/site/vercel.json
- packages/api-contract/src/contract/index.ts
- packages/api-contract/src/contract/settings.ts
- packages/api-contract/src/contract/site-domains.ts *
- packages/api-contract/src/contract/sites.ts
- packages/api-contract/src/quota.ts
- packages/config/src/feature-keys.ts
- packages/config/src/features.ts
- packages/config/src/index.ts
- packages/config/src/site-limits.ts
- packages/db/migrations/platform/4500_site_domains.sql
- packages/db/migrations/platform/4501_site_switch.sql
- packages/db/migrations/platform/4502_provision_tenant_region_and_sites.sql
- packages/db/migrations/tenant/4502_sites.sql
- packages/db/migrations/tenant/4503_site_versions.sql
- packages/db/migrations/tenant/4504_site_approvals.sql
- packages/db/migrations/tenant/4505_site_previews.sql
- packages/db/migrations/tenant/4506_site_outcomes.sql
- packages/db/migrations/tenant/4507_site_images.sql
- packages/db/migrations/tenant/4508_site_flags.sql
- packages/db/src/contract.ts
- packages/db/src/db-limits.ts
- packages/db/src/env.ts
- packages/db/src/index.ts
- packages/db/src/platform-api.ts
- packages/db/src/schema/platform.ts
- packages/db/src/schema/tenant.ts
- packages/db/src/tenant-db.ts
- packages/db/src/tenant-tables.ts
- packages/db/src/tenant-work.ts
- packages/i18n/locales/ar-XB.json
- packages/i18n/locales/en.json
- packages/server-admin/src/lifecycle/delete.ts
- packages/server-admin/src/lifecycle/export-columns.ts
- packages/server-admin/src/lifecycle/export.ts
- packages/server-admin/src/restore/outside.ts
- packages/server/package.json
- packages/server/src/adapters/hosting.ts
- packages/server/src/app.ts
- packages/server/src/assistant/index.ts
- packages/server/src/assistant/locales/en.json
- packages/server/src/assistant/names.ts
- packages/server/src/assistant/reactions.ts
- packages/server/src/assistant/rules/index.ts
- packages/server/src/assistant/rules/siteDomains.ts
- packages/server/src/assistant/rules/siteImages.ts
- packages/server/src/assistant/rules/sites.ts
- packages/server/src/assistant/rules/types.ts
- packages/server/src/automations/exceptions.json
- packages/server/src/cron.ts
- packages/server/src/custom-domains.ts
- packages/server/src/domain-events.ts
- packages/server/src/domain.ts
- packages/server/src/emails/domain-notice.tsx
- packages/server/src/emails/index.ts
- packages/server/src/emails/locales/en.json
- packages/server/src/jobs/index.ts
- packages/server/src/middleware/runtime.ts
- packages/server/src/procedures/index.ts
- packages/server/src/procedures/settings.ts
- packages/server/src/procedures/site-domains.ts *
- packages/server/src/procedures/sites.ts
- packages/server/src/routes/health.ts
- packages/server/src/settings-module/modules.ts
- packages/server/src/settings-module/store.ts
- packages/server/src/sites/addresses.ts
- packages/server/src/sites/app.ts
- packages/server/src/sites/assets.ts
- packages/server/src/sites/domains.ts
- packages/server/src/sites/erase.ts
- packages/server/src/sites/headers.ts
- packages/server/src/sites/health.ts *
- packages/server/src/sites/holds.ts
- packages/server/src/sites/host.ts
- packages/server/src/sites/images.ts
- packages/server/src/sites/index.ts
- packages/server/src/sites/jobs.ts
- packages/server/src/sites/keyed.ts
- packages/server/src/sites/loaders.ts
- packages/server/src/sites/outcomes.ts
- packages/server/src/sites/pages.ts
- packages/server/src/sites/pick.ts
- packages/server/src/sites/preview-pages.ts *
- packages/server/src/sites/preview.ts
- packages/server/src/sites/register.ts *
- packages/server/src/sites/routes.ts *
- packages/server/src/sites/search.ts
- packages/server/src/sites/secrets.json *
- packages/server/src/sites/serve.ts
- packages/server/src/sites/settings.ts
- packages/server/src/sites/shown-pictures.ts
- packages/server/src/sites/stand-in.ts *
- packages/server/src/sites/store.ts *
- packages/server/src/sites/testing.ts
- packages/server/src/sites/visitor.ts
- packages/server/src/tenant-payments/prepare.ts
- packages/server/src/tenant-payments/seams.ts
- packages/server/src/testing.ts
- packages/settings-registry/src/define.ts
- packages/ui/tailwind.ts
- packages/db/src/testing.ts * (a type is exported; for tests only)

Beside them, as the brief names them: main's role-safety.ts and role-check.ts in packages/db/src, and the guard of regions.
