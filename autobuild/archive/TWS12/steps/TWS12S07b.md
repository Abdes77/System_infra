# TWS12S07b · The reports for staff, watching all websites, and the seam for making one

## Outcome

Staff read what visitors reported and work it off. Three reports from different addresses in a day raise an alarm. The e-mail address is gone after 90 days and the whole report after 24 months, whatever became of it.

The platform sees how the websites do: how many requests ended in an error, were slow or were refused as robots, and how many entries failed, for each site and hour. Alarms speak for all websites together, never one for each company. Staff can ask the automation to propose a website for a company as soon as that automation is in `main`; until then they are told that it is not there.

## Read

- autobuild/SPEC.md, Q45.1205; packages/db/migrations/platform/4565_site_reports.sql, autobuild/reports/TWS12S07a.md
- packages/server-admin/src/sites/ list.ts, stop.ts, alert-rules.ts; packages/server-admin/src/fleet/ tick.ts (a part, its budget), alerts.ts (head)
- autobuild/SPEC.md, Q45.1206, Q45.1207; autobuild/specs/TWS4/SPEC.md, Q45.401 and Q45.402 (what will answer)
- apps/site/server/index.ts, packages/server/src/sites/health.ts (`siteEntry`), app.ts, host.ts (`resolveSiteHost`), door/index.ts (`doorRefusal`: the header `x-door`), door/table.ts (`TABLE_MS`, why few statements run at once)
- packages/server-admin/src/sites/detail.ts

## Owns

- packages/db/migrations/platform/4568_site_measures.sql (new); packages/db/src/ contract.ts, platform-api.ts, schema/platform.ts; packages/db/test/site-measures.test.ts (new), client-role.extras.json; packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/ client-functions.test.ts, world.ts (`readFingerprint` reads `platform.site_measures`; tenant B has rows)
- packages/server/src/sites/host.ts: **one function that only reads**, `keptSiteHost(hostname)` with the optional `kept` of the resolver: the website of a name that is kept already, without asking. Reason: an answer of the site app does not say whose it was, and asking the resolver would cost one statement for every made-up host, which it never keeps. Nothing else there changes
- packages/server/src/sites/ measures.ts, builder.ts (new), index.ts (exports); apps/site/server/index.ts (**one line**: the app is wrapped); packages/server/test/sites/measures.test.ts (new)
- packages/api-contract-admin/src/sites.ts with its test; packages/server-admin/src/sites/ reports.ts, part.ts, build.ts (new), alert-rules.ts, detail.ts, index.ts; procedures/sites.ts, procedures/index.ts, audit.ts (lines); fleet/tick.ts (the name and the line of the part), fleet/alert-rules.ts, fleet/locales/en.json; restore/outside.ts, lifecycle/delete.ts (one entry each)
- packages/server-admin/test/ sites/, fleet, export-delete; docs/contracts/tenancy.md section 3, tools/contract-frozen.json, docs/ARCHITECTURE.md section 10, docs/DECISIONS.md (end)

## Do not change

What TWS1 and TWS18 built stays as it is, beyond the lines "Owns" names: packages/server/src/sites/ store.ts, serve.ts, pages.ts, host.ts (but for the one function "Owns" names), domains.ts, holds.ts, preview.ts, preview-pages.ts, headers.ts, health.ts, routes.ts, search.ts, app.ts, images.ts, shown-pictures.ts, outcomes.ts, visitor.ts, jobs.ts, door/**; packages/server/src/procedures/sites.ts; packages/server/src/custom-domains.ts; migrations that exist; tools/kpi/sites.mjs and sites/lib.mjs. Also autobuild/** but your report, apps/client, apps/portal, and whatever autobuild/specs/TWS8/SPEC.md and autobuild/specs/TWS3/SPEC.md name under "Owns" (built by others at the same time). If the step cannot do without more, take the smallest seam and give its reason under `Deviations:`. Of apps/site/server/index.ts only the one line. The way in for reports (S07a) stays as it is.

## Interfaces

1. **`staff.sites.reports.list({ state?, tenantId?, siteId?, cursor? })`** (`sites.read`), newest first, 50 a page, and **`staff.sites.reports.close({ id, note })`** (`sites.manage`; twice: the first note stays, `CONFLICT` `already_done`). The text is a stranger's: it is returned as text, never as an address to press, and stands in no alert, mail or audit row. The company is not told of a report.
2. **The alarm** `sites_reported` (critical, tenant, key with the site): three or more open reports with `new_sender` within 24 hours; params are ids and the count. It ends when they are worked off or the site is stopped.
3. **Cleaning**: a fleet part `sites`, once a day, in batches, within the tick's budget: `email` is emptied 90 days after the report, and **every report is deleted 24 months after it was made, open or done**, private ones too. The clock is the database's.

**Watching, and the seam for making one** (the second half; its old rows go in the same part `sites`, its alarms stand in the same file):

4. **4568 `platform.site_measures`**: `(tenant_id, site_id, hour, kind)` primary key, `count` bigint; kinds `requests`, `errors` (5xx of ours), `slow` (over 1 s), `refused` (the door's `refused`, `too_many`, `proof_needed`), `failed_entries`. `platform_api.site_measures_add(p_rows jsonb)` for `erp_client`: at most 500 rows a call, added in the order of the key so that two calls never wait for each other, hours older than a day or in the future refused, `synchronous_commit` off as at the door. Numbers only: no path, no address, no host. Kept 72 hours; the part `sites` deletes older ones in batches.
5. **`measured(app)`** wraps what `createSiteApp` returns, in apps/site/server/index.ts, and changes no answer. It counts in memory and writes at most once in 30 s for a process, one statement, after an answer, never waited for, at most 1.5 s; at most 2,000 sites are held, the rest is counted as lost in the log. A write that fails is tried once more with the next one and then dropped: it is a measure, no record. What cannot be given to a site (an unknown host, no database) is not counted here; errors of ours go to the error reports as today.
6. `failed_entries` is TWS8's to add, with `addSiteMeasures([{ tenantId, siteId, kind: 'failed_entries', count }])` of `@erp/server/sites`: the report says so under `For the chain session:`.
7. **Three alarms**, each over the last 60 minutes of all websites (warning, `platform`, every 300 s): `sites_failing` (at least 500 requests, and errors at least 2 % or slow ones at least 10 %), `sites_refusing` (at least 1,000 refused as robots) and `sites_entries_failing` (at least 20 failed entries; nobody writes these before TWS8, so the test puts rows in by `site_measures_add`). Params: the numbers, the shares and how many sites are concerned. `staff.sites.get` gets the numbers of the last 24 hours of the one site.
8. **`staff.sites.build({ tenantId, siteId?, wish? })`** (`sites.manage`) → `{ started: true, buildId }`. The seam `setSiteBuilder(start)` and `siteBuilder()` stand in packages/server/src/sites/builder.ts; TWS4 will set it. **Nobody does today**: the answer is `CONFLICT` `automation_missing`, and `staff.sites.get` says `canBuild: false`. What is made is a proposal: the yes stays the company's. `wish` is staff's text, at most 1,000 characters; it is redacted in `platform.staff_audit`.
9. docs/contracts/tenancy.md section 3 names the function. The table stays out of the export a customer gets; deletion of a tenant removes its rows. **The frozen contract** (docs/HOWTO.md, "How to change a frozen contract"): after the change of docs/contracts/tenancy.md run `pnpm contract:record`; fill in `clause`, `reason` ("standing consent of the owner" and what the function is for) and `review` (`autobuild/reports/TWS12S07b.review.md`) in the line it prints and put it at the end of docs/DECISIONS.md. The reviewer's report has to name `docs/contracts/tenancy.md` by its full path.

- Lists that count (a red of stack A, found only by the whole run): every new alert rule changes the list and number in packages/server-admin/test/fleet/alert-rules.test.ts AND the number and comment in packages/server-admin/test/lifecycle/alert-rules.test.ts; `ADS_WRONG_ACCOUNT_RULE` stays last; texts in fleet/locales/en.json. A new fleet part: the part lists of revenue/daily, experiments/tick, automations/part and playbooks/work (packages/server-admin/test). A new staff procedure: coverage, gate/gate, overrides/no-record-data, tenant-access/logged, staff-roles/matrix. A new job, event or mail: packages/server/test isolation-jobs/sites.ts, sites/store.test.ts, email/union.test.ts. The step's gate runs them. Such a number is set to the new truth, never loosened.

## Done when

- `pnpm test packages/server-admin/test/sites packages/server-admin/test/coverage.test.ts packages/api-contract-admin/test` passes: pages while new reports come in, the filters, roles with one permission each, hostile text, `close` twice and by two at once.
- `pnpm test packages/server-admin/test/fleet` passes: the alarm at three senders and not at three reports of one, at 24 hours and a second, after it was worked off; no text of a report in any alert, mail or log.
- The cleaning: `email` one second before and after 90 days; an open and a done report one second before and after 24 months; 5,000 rows in batches; a part that is killed goes on; a second run writes nothing.
- `pnpm test` of packages/db/test/site-measures.test.ts, packages/db/test/security, packages/db/test/contract and packages/server/test/isolation/ client-functions.test.ts, platform-api.test.ts, definer-temp-types.test.ts passes: 20 calls at once with the same sites in other orders lose nothing and do not wait for each other for ever; bad rows write nothing.
- `pnpm test packages/server/test/sites/measures.test.ts packages/server/test/sites/app.test.ts` passes: each kind; an answer is the same byte for byte with and without the wrapper, also while the table does not answer; one statement in 30 s under 1,000 requests; the memory's bound; an error while counting never reaches a visitor.
- `pnpm test packages/server-admin/test/sites packages/server-admin/test/fleet packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete packages/server-admin/test/coverage.test.ts packages/api-contract-admin/test` passes: each of the three alarms of the measures at its threshold and just below it, failed entries with stand-in rows; none names a company; the export of a company holds no row of `platform.site_measures`; `build` without and with a stand-in builder, and with one that fails.
- A case proves that no staff procedure and no builder's result puts a version online: the store refuses a yes without a person.
- The time a request spends in the wrapper is in the report (median of 10,000, under 50 microseconds).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- every report is deleted 24 months after it was made, whether it was worked off or not; its e-mail address after 90 days.
- measures of the websites are numbers by site and hour, kept 72 hours; three alarms for all websites together: errors and slow pages, refused robots, failed entries.
- a count that cannot be written is lost: the alarm needs the size of the numbers, not each of them.
- `staff.sites.build` answers `automation_missing` until TWS4 sets the builder (Q45.1207: "if it is in `main`").

## For the reviewer

You did not see the work and try to break it. **Reports**: can a stranger open the alarm cheaply, or hide it from staff by a flood? Does anything of a report act in the staff's browser or mail? Is there a report the cleaning never reaches? **Measures**: make the wrapper change, delay or lose an answer. Fill its memory with made-up hosts. Can a visitor open or hide the alarms cheaply? What does the write do to the two platform connections of the site app while the door needs them? **List each changed frozen file by its full path** (`docs/contracts/tenancy.md`). Say for each half what you tried. Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **The last proof in one command**: `bash autobuild/handoff/TWS12/side.sh <test paths>` runs the tests as one vitest run with typecheck, lint and check beside it, as the gate does; it takes the place of the single commands under "Done when".
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: the tests of packages/db beside typecheck, then those of packages/server-admin; the reading of the wrapper alone. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** TWS12S07a, TWS12S07b and TWS12S10 stand on each other and share one whole `pnpm verify` on the last reviewed code (board order 1214); the orchestrator runs it after the review of TWS12S10, alone on the machine (`autobuild/handoff/TWS12/package-tests.sh`), and the gate asks for it by the hash of the code. So what you leave behind is built upon before that run: the tests of this step, typecheck, lint and check have to be green on your own code when you end. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S07b: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

The public form (S07a), the automation (TWS4), entries of forms (TWS8), visits (TWS3), pages (S10).
