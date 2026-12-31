# TWS12S07b · Reports for staff: list, alarm and cleaning

## Outcome

Staff read what visitors reported and work it off. Three reports from different addresses in a day raise an alarm. The e-mail address is gone after 90 days and the whole report after 24 months, whatever became of it.

## Read

- autobuild/SPEC.md, Q45.1205; packages/db/migrations/platform/4565_site_reports.sql, autobuild/reports/TWS12S07a.md
- packages/server-admin/src/sites/ list.ts, stop.ts, alert-rules.ts; packages/server-admin/src/fleet/ tick.ts (a part, its budget), alerts.ts (head)

## Owns

- packages/api-contract-admin/src/sites.ts with its test; packages/server-admin/src/sites/ reports.ts, part.ts (new), alert-rules.ts, index.ts; procedures/sites.ts, procedures/index.ts, audit.ts (lines); fleet/tick.ts (the name and the line of the part), fleet/alert-rules.ts, fleet/locales/en.json
- packages/server-admin/test/sites/, packages/server-admin/test/fleet; docs/ARCHITECTURE.md section 10, docs/DECISIONS.md (end)

## Do not change

What TWS1 and TWS18 built stays as it is, beyond the lines "Owns" names: packages/server/src/sites/ store.ts, serve.ts, pages.ts, host.ts, domains.ts, holds.ts, preview.ts, preview-pages.ts, headers.ts, health.ts, routes.ts, search.ts, app.ts, images.ts, shown-pictures.ts, outcomes.ts, visitor.ts, jobs.ts, door/**; packages/server/src/procedures/sites.ts; packages/server/src/custom-domains.ts; migrations that exist; tools/kpi/sites.mjs and sites/lib.mjs. Also autobuild/** but your report, apps/client, apps/portal, and whatever autobuild/specs/TWS8/SPEC.md and autobuild/specs/TWS3/SPEC.md name under "Owns" (built by others at the same time). If the step cannot do without more, take the smallest seam and give its reason under `Deviations:`. The way in (S07a) stays as it is.

## Interfaces

1. **`staff.sites.reports.list({ state?, tenantId?, siteId?, cursor? })`** (`sites.read`), newest first, 50 a page, and **`staff.sites.reports.close({ id, note })`** (`sites.manage`; twice: the first note stays, `CONFLICT` `already_done`). The text is a stranger's: it is returned as text, never as an address to press, and stands in no alert, mail or audit row. The company is not told of a report.
2. **The alarm** `sites_reported` (critical, tenant, key with the site): three or more open reports with `new_sender` within 24 hours; params are ids and the count. It ends when they are worked off or the site is stopped.
3. **Cleaning**: a fleet part `sites`, once a day, in batches, within the tick's budget: `email` is emptied 90 days after the report, and **every report is deleted 24 months after it was made, open or done**, private ones too. The clock is the database's.

## Done when

- `pnpm test packages/server-admin/test/sites packages/server-admin/test/coverage.test.ts packages/api-contract-admin/test` passes: pages while new reports come in, the filters, roles with one permission each, hostile text, `close` twice and by two at once.
- `pnpm test packages/server-admin/test/fleet` passes: the alarm at three senders and not at three reports of one, at 24 hours and a second, after it was worked off; no text of a report in any alert, mail or log.
- The cleaning: `email` one second before and after 90 days; an open and a done report one second before and after 24 months; 5,000 rows in batches; a part that is killed goes on; a second run writes nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- every report is deleted 24 months after it was made, whether it was worked off or not; its e-mail address after 90 days.

## For the reviewer

You did not see the work and try to break it. Can a stranger open the alarm cheaply, or hide it from staff by a flood? Does anything of a report act in the staff's browser or mail? Is there a report the cleaning never reaches? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: the tests of packages/server-admin/test/sites beside those of the fleet. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** After the review the orchestrator runs, alone on the machine and on exactly the reviewed code, a whole `pnpm verify` (due at this step; it takes the place of the package tests) (`autobuild/handoff/TWS12/package-tests.sh`); the gate asks for it by the hash of the code. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S07b: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

The page (S10), the public form (S07a).
