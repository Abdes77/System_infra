# TWS12S06b · Looking at what was found, and clearing it

## Outcome

Staff read what was found in a flagged version without opening a hostile page, and let it go on with a reason. Nothing goes online by that: the company's admins are told that they can go on, and the yes stays theirs. The staff list is right within a minute, not the next night.

## Read

- autobuild/SPEC.md, Q45.1204; autobuild/reports/TWS12S06a.md; packages/server/src/sites/ risk.ts (`riskFindings`), tell-job.ts, state-job.ts, store.ts (`changeSite`, `WAITS_FOR_STAFF`)
- packages/db/migrations/tenant/ 4504_site_approvals.sql (`staff_cleared`: which role, which trigger), 4508_site_flags.sql
- packages/server-admin/src/sites/ stop.ts, detail.ts (the pattern of S02 and S03); packages/server/src/notifications/kinds.ts

## Owns

- packages/api-contract-admin/src/sites.ts with its test; packages/server-admin/src/sites/ clear.ts, look.ts (new), index.ts; procedures/sites.ts, procedures/index.ts, audit.ts (lines); packages/server-admin/test/sites/, packages/server-admin/test/tenant-access/logged.test.ts (rows)
- packages/server/src/sites/tell-job.ts (the third event), packages/server/src/notifications/kinds.ts and locales/en.json; packages/server/test/sites/tell-job.test.ts, packages/server/test/isolation-jobs/sites.ts
- docs/ARCHITECTURE.md section 10, docs/DECISIONS.md (end)

## Do not change

What TWS1 and TWS18 built stays as it is, beyond the lines "Owns" names: packages/server/src/sites/ store.ts, serve.ts, pages.ts, host.ts, domains.ts, holds.ts, preview.ts, preview-pages.ts, headers.ts, health.ts, routes.ts, search.ts, app.ts, images.ts, shown-pictures.ts, outcomes.ts, visitor.ts, jobs.ts, door/**; packages/server/src/procedures/sites.ts; packages/server/src/custom-domains.ts; migrations that exist; tools/kpi/sites.mjs and sites/lib.mjs. Also autobuild/** but your report, apps/client, apps/portal, and whatever autobuild/specs/TWS8/SPEC.md and autobuild/specs/TWS3/SPEC.md name under "Owns" (built by others at the same time). If the step cannot do without more, take the smallest seam and give its reason under `Deviations:`.

## Interfaces

1. **`staff.sites.look({ tenantId, siteId, versionId })`** (`sites.manage`, a read of the tenant with its row): the codes, `riskFindings`, and the texts and links of the document by page, as plain text. It answers the id of the newest flag. A company's text is cut at 200 characters a piece and 100,000 in all, and the answer says when it was cut.
2. **`staff.sites.clear({ tenantId, siteId, versionId, flagId, reason })`** (`sites.manage`): a row `staff_cleared` as `erp_admin`, under the site's lock and only when `flagId` is still the newest flag of that version, else `CONFLICT` `stale`: nobody clears what they have not seen. Without a flag that waits: `CONFLICT` `not_flagged`. It moves no pointer and puts nothing online.
3. **It writes two events**: `site.state.changed { siteId }`, so that `sites.state` puts the platform row right at once and the alert ends, and `site.version.cleared { siteId, versionId }`, on which `sites.tell` tells the admins in the form of S03 (kind `site.cleared`, one service mail and one notice for each admin and event).
4. **Clearing holds for the findings of that version**, not for their kind: a code carries a hash of what matched (S05). A new finding in the same version, or the same finding in a new version, waits again.

## Done when

- `pnpm test packages/server-admin/test/sites packages/server-admin/test/coverage.test.ts packages/server-admin/test/tenant-access packages/api-contract-admin/test` passes: `clear` with an old flag, by a role without `sites.manage`, for another company's version, for a version of another site, twice, at the same moment as a new flag; after `clear` the company's own yes works and no site changed its state by it.
- A case runs the whole way with the real jobs: flagged, cleared, **then a new bad host and a new look-alike each flag the same version again at night**, and the cleared finding alone does not.
- A case proves that after `clear` `platform.site_states` is right and the alert ends by the event job, with the daily jobs switched off in the test.
- `look` for a hostile document (markup, right-to-left marks, 400,000 bytes) answers text only, in its bounds; the row in the company's log is there before the answer.
- `pnpm test packages/server/test/sites/tell-job.test.ts packages/server/test/notifications packages/server/test/isolation/jobs.test.ts` passes with the third kind: once for each admin, also for a company that is `restricted`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- clearing holds for the findings that were there, by the hash of what matched; a new finding of the same kind waits again.
- staff read a flagged version as text and links, never as a page.

## For the reviewer

You did not see the work and try to break it. Can anybody but staff with `sites.manage` clear, or clear something newer than what was shown? Does clearing put anything online? Can a company learn from answers, notices or mails which words or hosts are on the list? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: the tests of packages/server-admin beside those of packages/server. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** After the review the orchestrator runs, alone on the machine and on exactly the reviewed code, all tests, of every vitest project, of the packages this step changed and of those that use them or read their files by path (`autobuild/handoff/TWS12/package-tests.sh`); the gate asks for it by the hash of the code. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S06b: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

The page (S10), the nightly job (S06a), a change of the lists.
