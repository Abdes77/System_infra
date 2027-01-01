# TWS1S12 · Independent review as an attacker, and hardening

## Outcome

Somebody who built none of it has tried to see, change or put online what is not theirs, and each hole found is closed at its cause with a case that failed before. The required review on the stronger model is written down as owed before the merge, with the files it has to read.

## Needs from TWS7 and TWS18

Nothing new. The reviews of the parts these tracks own are theirs and are done: TWS7S11 (`@erp/site`) and TWS18S14 with its repairs S14b (the door); both tracks are in main. A hole you find in their files is reported under `For the chain session:` with a way to repeat it, not repaired here.

## Read

- autobuild/SPEC.md, "Independent review", "Frozen clauses changed", Q45.103, Q45.106, Q45.110, Q45.115, Q45.116; docs/design/part-45.md section 13
- the files under "Files of the closing isolation review" below
- the findings of autobuild/reports/TWS1S*.review.md and TWS1S08b.reading-3.md; autobuild/FINDINGS.md, TWS1-F1 and TWS1-F2; what S11a and S11b measured, if they are done (this step does not wait for a speed target); the head and the last lines of autobuild/FABLE_OWED.md

## Owns

- repairs in the files S01 to S11b own; packages/server/test/sites/attacks.test.ts, packages/db/test/sites-attacks.test.ts (new)
- packages/server/src/sites/health.ts, secrets.json and packages/server/test/sites/health.test.ts (the three points below)
- packages/db/src/tenant-tables.ts, the comment at `site_previews` (TWS1-F2); autobuild/FINDINGS.md, only the state of TWS1-F1 and TWS1-F2 and new rows of this track
- **autobuild/FABLE_OWED.md: one new row at its end** (this brief names the file, so rule 11 allows it); docs/THREAT_MODEL.md; docs/DECISIONS.md (end)
- packages/api-contract/src/contract/site-domains.ts, packages/server/src/procedures/site-domains.ts and their tests, for `list` and `remove` (below)
- packages/db: the type `TestTenant` exported from `@erp/db/testing`, one line, if it is still missing there (packages/server/test/sites/*support.ts import it; it stands in packages/db/src/contract.ts)
- packages/db/migrations/platform/4509_* or tenant/4509_* for a repair that needs one, additive (S11b may have used the tenant's)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns". packages/db/src/role-safety.ts is the keeper's (order 1201).

## What to attack

You did not build this. Answer each question **by trying, with a case**, not by reading alone; keep the cases that hold.

1. **Host to tenant.** Any `Host`, `X-Forwarded-Host`, port, dot, letter case, international spelling, two values, a preview name, a name just let go and taken by another: can a request reach a tenant its host does not name? Also a site of a tenant another region serves, and `provision_tenant` with a region and a website name at once (platform 4502 holds both halves: the region and the look at `site_domains`).
2. **A name on two surfaces**, by order, by timing, by all four functions that write names, by `activate` after the other surface took it, by the job.
3. **The triggers behind the yes**: insert, update, `on conflict`, two at once, a savepoint, a time in the future, each as `erp_client` **and** as `erp_admin`; a definer function that runs as the owner. **`tenant_fn.restore_swap` again:** the review of S02 put a site online as `erp_admin` with a yes nobody gave (autobuild/reports/TWS1S02.review.md, finding 1). Look for tenant migrations 3811 to 3814 (`ls packages/db/migrations/tenant/381*`), track TS10B's repair; on 31 December 2026 none of the four was in main ac70546eec, only 3810 with the function as it was. All four there: try the same way again, keep the case, and say whether it is closed. Not all there: the hole is open; record it so in the report and docs/THREAT_MODEL.md, with the sentence that `sites.core` stays off until they are in `main` together (order 259), write no case that is red or skipped, and no new version of the function (4509 would undo theirs).
4. **Who may say yes**: support staff, a role preview, an API key, a job, a step of a workflow, an actor of the portal, the assistant, a viewer, a person removed a second ago, a person of another tenant with the same address, two tabs with an old `rev`. The same for `back` and `resume`, which put something online. The hourly limits of the yes and the withdrawal: can a withdrawal be kept from somebody?
5. **The preview token**: guessed, altered, of another host, expired, of a version flagged since; does it end up in a log, a `Referer`, an audit row, the network's cache? A private link and a style address have no limit of requests and read the database each time: judge both together, and repair it when it is small. **TWS1-F2:** private links go on after a restore of the tenant, while packages/db/src/tenant-tables.ts and docs/DECISIONS.md say they are gone. A restore leaves sites and versions as they are (`keep`), so a link shows what it showed: make the text true, or the links end with the restore if you find harm in it; with a test either way.
6. **What a kept answer depends on**: headers, cookies, query, `HEAD`, a language, mode, a part switched off, two tenants alike; poisoning by an error or by a 404 of another site. The public address of a picture (S08c, TWS1-F1): a picture only a version without a yes names, a flagged or withdrawn version, the 21st version with a yes, another width, a query, another writing of the address.
7. **What the marks `lockExempt` open** to a tenant that is shut, and `sites.` keys that stay in `restricted`. The staff's setting `sites.unpaid.website` (S08d): a customer who looks for it with `settings.module.list`, `get` or `set`, in an export or in a refusal; `keep` for a company that is closed, stopped or deleted; `pages` with every route that takes something; the website of a workspace that was closed and is opened again.
8. **The app's own list**: every route with every "off"; the list of loaders and routes a stranger can reach; every key the app may hold; `isOwnSite` (packages/server/src/sites/host.ts) and `isActiveSiteAddress` (only packages/server/src/tenant-payments/seams.ts has it) with odd names. A "yes that holds" stands in sites/holds.ts and, in another form for speed, as `YES_HOLDS_IN_MAX` in sites/pages.ts: hold both to the same answer. The payments' question about an address (`SiteGate.live(hostname, within?)`, used in tenant-payments/seams.ts and prepare.ts): the site is read in the caller's open transaction, nothing of it is kept, another tenant's site is unknown. Read it as an independent eye: docs/HUMAN_TODO.md 12.TWS9-1 asks for exactly that before `payments.tenant` is switched on; the report says it in one line `Address question:`.
9. **Personal data** in audit rows, events, logs and errors, searched for with a marked value sent in everywhere a stranger can send one.
10. **The stand-in of the risk check** is accepted outside the hosting when `APP_ENV` is missing or mistyped (`refusalApplies` of domain.ts knows only "production"). Judge the stricter form of packages/script-sandbox/src/env.ts: `development` or `test` by name, and no hosted environment; with it the local stack, .env.e2e, the KPI runs and the tests must name theirs.

**The company that cancelled** (ruling of 30 December 2026, orders 974 and 976). Its website is offline once its paid time is over, whatever staff chose. Only where the stage is `shut` and the choice is `keep`, `pass` in serve.ts asks `platform_api.workspace_end(tenant).cancelled` (boolean, never null; track TUI26, platform migration 5990): true is offline with the why `closed`, false leaves the choice in force. Look whether 5990 is in the branch (`ls packages/db/migrations/platform/5990*`; not in main ac70546eec). There: this track landed second, so the question and its test belong here, in that one place, kept no longer than the choice itself (20 s), for `open` and for `live`, and an error of the question is an error, never "online". Not there: TUI26 adds it; write no copy of the function, and say so in the report.

**A statement that is cancelled before the server told its parameter types** (main's repair in packages/db/src/platform-api.ts, `typedTexts`, merged on 31 December): the driver then waits without an end and the connection is lost to the pool. `withinLimit` sends typed parameters now; `onOneConnection` (S03b, the way of every platform and tenant statement of the site app) does not. Prove with a server that goes silent whether the site app, which has 2 and 3 connections, loses one each time (packages/db/test/registry/unanswered.test.ts shows how); if so, repair it the same way with its case.

**Listing and removing an own domain without the feature key** (order 1312 (2), 31 December). `siteDomains.list` and `siteDomains.remove` answer although `sites.domains` is off for the tenant, so that a company that lost the part still sees its names and can let them go; `request` and `verify` ask for the key as before. The grant `customize`, the tenant and everything else stay as they are. Every procedure still names a feature key (CLAUDE.md): do it the way `portalDomains` does in chain E's repairs 19 (look for it in `origin/main`, else ask `git branch -r` for its branch and read it; if it is nowhere yet, take the key that stands for the basis every tenant has, and say which). The reference of the public API, the assistant's rules and the texts that say "needs the feature" follow. Cases: feature off: list and remove answer, request and verify do not; without the grant all four refuse; another tenant's name stays unknown. This changes a permission: the reviewer reads it a second time.

**Customers' own domains, repairs 19** (order 1312 (1), platform migration 2090): it changes custom-domains.ts and adapters/hosting.ts, as this track does. Its functions for request, verify and remove bring site names the new rules by themselves: call them, keep no copy of the rules. If it is in the branch, try question 2 against it; if not, the closing merge does.

**Three points of the third reading of health.ts**, looked at anew, because this file guards tenant isolation. Try to break each before and after the change.

- **The clock.** A clock set back stops the retries of the role check: `requestsAskFrom` compares `Date.now()`. Take `performance.now()` at both places and start at `Number.NEGATIVE_INFINITY`. The retry test fakes only `Date`: it fakes `performance` too, and moves it. The kept result (`ttlCache`) has a clock of its own: look at it as well.
- **Four names more that are refused**: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL`, `PGPASSWORD`, under "operators" in secrets.json; a database's own integration at the hosting company sets them, with the owner's role. Judge its other names in the same breath (`POSTGRES_PASSWORD`, `POSTGRES_URL_NON_POOLING`, `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NO_SSL`). `PGPASSWORD` is set in every job of .github/workflows/ci.yml: a test or a server that asks health with the process's own environment would be red only there, so give it one of its own; tools/dev/lib.mjs and tools/checks/deploy-build.mjs read the same list and take the names out by themselves.
- **The two times**: a test holds `[ROLE_WAIT_MS, ROLE_RETRY_MS]` to `[1_000, 1_000]`.

A repair changes the cause and stays small. A finding you leave open is a line in the report with its harm and the reason. Is tenant isolation, sign-in or permission changed by a repair, the review of this step reads it a second time.

## Files of the closing isolation review

The one required review on Fable (tenant isolation and permissions) is started by the chain session at the closing and comes **before the merge**; this step runs on the model of the plan and does not replace it. It must read at least these; bring the list up to date in the report with `git diff --name-only origin/main...HEAD -- apps packages`:

- packages/server/src/sites/ health.ts, secrets.json, serve.ts, host.ts, addresses.ts, app.ts, headers.ts, routes.ts, pages.ts, keyed.ts, preview.ts, preview-pages.ts, images.ts, shown-pictures.ts, store.ts, holds.ts, domains.ts, settings.ts, register.ts, stand-in.ts, loaders.ts, pick.ts, search.ts, visitor.ts, outcomes.ts, erase.ts, jobs.ts; apps/site/server/**
- packages/db/migrations/platform/4500, 4501, 4502; packages/db/migrations/tenant/4502 to 4508, and 4509 if there is one
- packages/server/src/custom-domains.ts, domain.ts, cron.ts (`siteDomainRules`), adapters/hosting.ts, middleware/runtime.ts, routes/health.ts; packages/server/src/tenant-payments/seams.ts, prepare.ts
- the staff setting of S08d: packages/server/src/settings-module/store.ts, packages/server/src/procedures/settings.ts (`settings.module.list`, commit f6cfbebd33), packages/settings-registry/src/define.ts (`staffOnly`)
- packages/api-contract/src/contract/sites.ts, site-domains.ts; packages/server/src/procedures/sites.ts, site-domains.ts; packages/server/src/assistant/rules/sites.ts, siteDomains.ts, siteImages.ts
- packages/db/src/ db-limits.ts, silence.ts, platform-share.ts, tenant-db.ts, tenant-work.ts, platform-api.ts, env.ts (`foreignDbUrls`), tenant-tables.ts; packages/server-admin/src/lifecycle/delete.ts, export.ts, export-columns.ts and restore/outside.ts (what a deletion, an export and a restore do with the websites); and main's role-safety.ts and role-check.ts, on which health.ts rests; the guard of regions as the site app meets it

## The row for autobuild/FABLE_OWED.md

One row in the form of the others: track TWS1, step TWS1S12, "independent review of the website server, required before the merge: tenant isolation (host to tenant, a name on one surface, the triggers behind the yes, kept answers, the role check of health.ts) and permissions (who may say yes, the preview token, `lockExempt`, the staff's setting); done on Opus at high; Fable owed by COORDINATION section 13 point 1; files: `autobuild/archive/TWS1/steps/TWS1S12.md`", and where: `git log --oneline --grep '^TWS1S'`, `autobuild/archive/TWS1/`.

## Done when

- `pnpm test packages/server/test/sites/attacks.test.ts packages/db/test/sites-attacks.test.ts` passes, with at least one case for each of the ten questions.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/tenant-payments/site-address.test.ts packages/server/test/settings-module packages/db/test/sites-yes.test.ts packages/db/test/site-domains.test.ts` passes.
- `pnpm kpi:k2 --gate` exits 0; only when a repair touched serving, the store or a trigger, `KWS_STEP=TWS1S12 node tools/kpi/sites.mjs --only KWS4,KWS6 --gate` exits 0 too, and the report says which it was; `pnpm kpi:k1 --gate` is run and shows 0 leaks. If a run is ended only because its time is over, and not on a leak, that is noted as "missed on time" with the cases counted and the work goes on (orders 327 and 402).
- `grep -c '| TWS1 | TWS1S12 |' autobuild/FABLE_OWED.md` says 1 and no other row changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Package tests: exit 0`, a table: question, tried, found, repaired where, and the lines `restore_swap:` (closed or open), `workspace_end:` (built here, or TUI26's), `Address question:` and `health.ts:` (the three points).

## For the reviewer

You did not see the work and try to break it. You are the second pair of eyes on isolation and permissions. Take the questions 1, 3, 4 and 6 and the three points of health.ts again without reading the builder's table first; then compare. **List every changed frozen file by its full path** if a repair touched one. Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You never run a full verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report: the orchestrator then has the package tests made again and puts the new line into your report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run touched tests: `--project node` alone leaves out most isolation and permission files.
- **What may run side by side** (4 CPUs, at most two heavy ones at once). The attack files of packages/db beside those of packages/server while you write them. K1, K2 and the KWS runs have times of their own: each runs alone, one after the other.
- **The tests of the touched packages** (order 1263, 31 December 2026, in place of a whole verify for this step). The gate needs the step's own checks, typecheck, lint, check, and ALL tests of the packages the step changed and of the packages and apps that use them, every vitest project of them (never `--project`). Find the users with `git grep -l '"@erp/<name>"' -- '*/package.json'`; a change in packages/server means packages/server, packages/server-admin and every app that depends on it; a change under tools means `tools`; a change under e2e alone means none. The report names the packages and has the line `Package tests: exit 0` at the start of a line, with the command and the counts below it, only when it is true on the final code. The next whole verify is due at TWS1S11b (every third step), then at the acceptance; the reds by chance below hold for it.
  - The builder makes everything else green first, writes the report without that line, names the command, and ends; the orchestrator runs it alone on the machine and adds the line. A reviewer who changes code names what has to run again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it with both results in the report; the full run is made again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S12: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

New behaviour, speed, files of TWS7 and TWS18, a review on another model.
