# TWS12S06a · The look switched on, and every night again

## Outcome

From here on every version is looked at when it is saved and before it goes online, and every night whatever is online, or can come online by one press, is looked at again with the lists of that day. What is found waits for staff; a site that is online stays online, and staff are told at once. A look that fails is counted, told and tried again. Everything else goes online at the company's yes without anybody.

## Read

- autobuild/SPEC.md, Q45.1204; packages/server/src/sites/ risk.ts, risk-look.ts and autobuild/reports/TWS12S05.md
- packages/server/src/sites/ register.ts, store.ts (`flagVersion`, `WAITS_FOR_STAFF`, `resumeSite`, `goBack`), pages.ts (`mayBeShown`), jobs.ts (`cleanSites`: slices), state-job.ts; packages/db/migrations/platform/4566_site_states.sql (`site_look_note`), tenant/4504_site_approvals.sql, tenant/4508_site_flags.sql; packages/jobs/src/account.ts
- packages/server-admin/src/sites/stop.ts; packages/server-admin/src/fleet/ alerts.ts (head), alert-rules.ts (`FLEET_RULES`), locales/en.json; docs/HOWTO.md, "Add an alert rule"
- packages/server/test/sites/register.test.ts and yes.test.ts (what they say about a process without a check)

## Owns

- packages/server/src/sites/register.ts: the line that sets the check; packages/server/src/sites/look-job.ts (new), one line in packages/server/src/jobs/index.ts; packages/server/src/sites/index.ts (exports, lines)
- packages/server-admin/src/sites/ stop.ts (`endStop`), alert-rules.ts; fleet/alert-rules.ts (lines) and fleet/locales/en.json
- packages/server/test/sites/look-job.test.ts (new), register.test.ts, packages/server/test/isolation-jobs/sites.ts; packages/server-admin/test/sites/; tests whose premise "no check is set" ends, named in the report
- .env.example (the comment at `SITES_RISK_CHECK`), docs/THREAT_MODEL.md, docs/ARCHITECTURE.md section 10, docs/DECISIONS.md (end)

## Do not change

What TWS1 and TWS18 built stays as it is, beyond the lines "Owns" names: packages/server/src/sites/ store.ts, serve.ts, pages.ts, host.ts, domains.ts, holds.ts, preview.ts, preview-pages.ts, headers.ts, health.ts, routes.ts, search.ts, app.ts, images.ts, shown-pictures.ts, outcomes.ts, visitor.ts, jobs.ts, door/**; packages/server/src/procedures/sites.ts; packages/server/src/custom-domains.ts; migrations that exist; tools/kpi/sites.mjs and sites/lib.mjs. Also autobuild/** but your report, apps/client, apps/portal, and whatever autobuild/specs/TWS8/SPEC.md and autobuild/specs/TWS3/SPEC.md name under "Owns" (built by others at the same time). If the step cannot do without more, take the smallest seam and give its reason under `Deviations:`. **packages/server/test/sites/risk-look.test.ts is locked**: it proves the limit of S05, and it has to hold unchanged once the real check is set. If it goes red, the code is wrong.

## Interfaces

1. **register.ts**: `setRiskCheck(lookWithin)` in every process, unless the stand-in is asked for and allowed. Where the stand-in is asked for in production it is ignored as today, and the real check is set. The key `look` is now in all four processes.
2. **Job `sites.look`**, a schedule once a day for tenants with `sites.core`, queue `bulk`, `account: 'records'` (a company that does not pay is looked at too). For **every** site, whatever its state: the version of the live yes and the version of the yes before it (`back`, `resume` and the end of a stop bring them online with one press), and every version with a yes for `test` that holds. It calls `siteRisk` itself, not `lookWithin`: it is no caller that could be driven, and takes nobody's place.
3. **How far it has come** stands in `platform.site_states` (`looked_on`, `look_after`), written by `site_look_note` of S01: one row for each company and site, so two companies at once never move each other's place. `regionCursor` is not used: its key is a name alone. At most 20 documents or 5 seconds a run, then `again`; the next run takes the sites whose day is not done, versions in the order of their ids. A site without a row gets it first (the copy of S01).
4. **What it finds** becomes a row of `site_flags` with `nightly`, only when a code is new for this version: a code names the finding (S05), so what staff have cleared is not flagged again each night, and a new bad host is. The site stays as it is; a challenger in a test is not shown any more (`mayBeShown`).
5. **A look that throws** (or finds no document) is caught for that version, counted in `look_failed` and logged with ids only; the rest goes on, and the next night asks again. Such a version is not flagged: a fault of ours must not hold everybody.
6. **`endStop` looks first**: before staff's end of a stop is written, the live version is looked at with `siteRisk` and flagged like at night. The stop ends all the same (the site is paused), and the store refuses to put a waiting version online. A look that throws: the stop does not end, `CONFLICT` `look_failed`.
7. **Telling staff**: three rules over `platform.site_states`, `subjectKind: 'tenant'`, params ids and counts only: `sites_flagged_live` (critical, a site that is online), `sites_flagged` (warning, one that waits) and `sites_look_failed` (warning, sites whose last night had failures). The first two end when nothing waits or the site is stopped, the third with a night without failure.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/procedures/sites.test.ts packages/server/test/isolation/sites.test.ts` passes: a false bank page is saved, waits, gets no private link and no yes; an honest one goes online at the yes alone; no process but one told to use the stand-in is without the real check (`register.test.ts`, all four); risk-look.test.ts unchanged.
- `look-job.test.ts`: a list that changed overnight flags a live site, which is still served, and a challenger, which is not; **the version before the live one, both versions of a paused and of a stopped site are flagged, and then `back` and `resume` are refused**; the same codes again: nothing; a new code: flagged; nothing found writes nothing.
- `look-job.test.ts`: two companies at once each finish their own sites; a run killed in the middle goes on where it was; two runs of one company write one flag; 1,100 versions of one company end within slices of 5 seconds; a company that is `restricted` and one that is `shut` are looked at.
- `look-job.test.ts`: a look that throws for one version of three: two are looked at, the count stands in the row, no text of the document is in the log, the alert opens and ends after the next good night.
- `pnpm test packages/server-admin/test/sites packages/server-admin/test/fleet packages/server-admin/test/coverage.test.ts` passes: the three alerts open, name no text of the company, and resolve; **a clean version saved over a flagged one puts `platform.site_states` right by the event job, and the alert ends without the nightly job**; `endStop` with a version today's list knows, and with a look that throws.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts` passes with the new job.
- docs/THREAT_MODEL.md says what the look catches and what it does not.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- the nightly look covers the live and the previous version of every site, stopped and paused ones too, and every version in a test; `back` and `resume` need no look of their own then: what they can bring online was looked at within a day. The seam if that is ever too long: a look before `changeSite` in `resumeSite` and `goBack` of store.ts.
- a live site that the nightly look flags stays online and an alert tells staff; one press stops it.
- a look that fails at night flags nothing, is counted, told to staff and tried again the next night; when a version is saved or agreed to, a failed look still refuses.
- the end of a stop looks at the live version first.

## For the reviewer

You did not see the work and try to break it. Is there a way online that passes no look: `back`, `resume`, the end of a stop, a yes for a test that becomes the site, a version from before the check, a process without it? Can one company's documents keep the job from the others, or one bad document from the rest of its company? Can the note of a day go backwards? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: the tests of packages/server/test/sites beside those of packages/server-admin/test/fleet; the isolation files alone. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** After the review the orchestrator runs, alone on the machine and on exactly the reviewed code, a whole `pnpm verify` (due at this step; it takes the place of the package tests) (`autobuild/handoff/TWS12/package-tests.sh`); the gate asks for it by the hash of the code. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S06a: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

Clearing (S06b), reports by visitors (S07a, S07b), pages (S10), a change of the store.
