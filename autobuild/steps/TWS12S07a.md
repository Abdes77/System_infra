# TWS12S07a · "Report this site": the public way in

## Outcome

Every website, and every private link to one, has a link "Report this site" in its footer. A visitor says what is wrong, without script and without an account, on a phone and by keyboard; the report reaches the platform's staff through the door and nobody else. An e-mail address is optional.

## Read

- autobuild/SPEC.md, Q45.1205 and the door's contract; docs/HOWTO.md, "Add a public endpoint to sites" (its example has the line of this rule); packages/server/src/sites/door/index.ts (head)
- packages/server/src/sites/ pages.ts (`makePage`), addresses.ts (`siteBase`, `findPage`), headers.ts, serve.ts (`SiteRoute`, `needs`, `goesOn`), preview.ts, preview-pages.ts (`previewBase`: why no token may stand in an address that leads away); apps/site/server/routes/index.ts
- packages/site/src/ render/frame.tsx (`Footer`), part.ts (`footerSlot`), text.ts, locales/; packages/server/test/sites/door/drivers.ts, packages/server/test/sites/order.test.ts
- packages/server/src/middleware/ client-ip.ts, route-limiter.ts (`addressKey`); packages/db/migrations/platform/4566_site_states.sql and autobuild/reports/TWS12S01.md
- tools/kpi/sites/ kws2.mjs and lib.mjs (`startBrowser`: axe over a website in Chromium), tools/kpi/test/device.test.ts

## Owns

- packages/db/migrations/platform/4565_site_reports.sql (new); packages/db/src/ contract.ts, platform-api.ts, schema/platform.ts; packages/db/test/site-reports.test.ts (new), packages/db/test/client-role.extras.json; packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/ client-functions.test.ts, world.ts (`readFingerprint` reads `platform.site_reports`; tenant B has one)
- apps/site/server/routes/report.ts (new), index.ts (its line); packages/server/src/sites/ report.ts, report-page.tsx (new), index.ts (exports); door/rules.ts (one line) and packages/server/test/sites/door/drivers.ts (one driver); pages.ts and preview-pages.ts (**one line each**: point 2)
- packages/site/locales/ en.json, sv.json, ar.json (keys `report.*`); packages/site/src/index.ts (**one line**: `siteText` is not exported today)
- packages/server-admin/src/restore/outside.ts, lifecycle/delete.ts (one entry each); packages/server-admin/test/export-delete
- tools/kpi/test/site-report-page.test.ts (new; since S11's review its walk is e2e/site-report.ts, called by e2e/sites.spec.ts); docs/contracts/tenancy.md section 3, tools/contract-frozen.json, docs/THREAT_MODEL.md, docs/ARCHITECTURE.md section 10, docs/DECISIONS.md (end)

## Do not change

What TWS1 and TWS18 built stays as it is, beyond the lines "Owns" names: packages/server/src/sites/ store.ts, serve.ts, pages.ts, host.ts, domains.ts, holds.ts, preview.ts, preview-pages.ts, headers.ts, health.ts, routes.ts, search.ts, app.ts, images.ts, shown-pictures.ts, outcomes.ts, visitor.ts, jobs.ts, door/**; packages/server/src/procedures/sites.ts; packages/server/src/custom-domains.ts; migrations that exist; tools/kpi/sites.mjs and sites/lib.mjs. Also autobuild/** but your report, apps/client, apps/portal, and whatever autobuild/specs/TWS8/SPEC.md and autobuild/specs/TWS3/SPEC.md name under "Owns" (built by others at the same time). If the step cannot do without more, take the smallest seam and give its reason under `Deviations:`. Of pages.ts and preview-pages.ts only the one line of point 2, of door/rules.ts only the line of the rule. Nothing else of packages/site/src: a page takes the link through `footerSlot`.

## Interfaces

1. **4565 `platform.site_reports`**: `id`, `command_id` unique, `tenant_id`, `site_id`, `version_id`, `private` (made from a private link), `page` (the key of the page, never an address), `reason` (`false_identity`, `asks_for_secrets`, `fraud`, `illegal`, `harmful`, `copied`, `other`), `text` (at most 2,000 characters), `email` null, `suspect`, `new_sender`, `state` (`open`, `done`), `at`, `done_at`, `done_by`, `note`. `platform_api.site_report_put(...)` for `erp_client` answers whether it is new; a second call with the same command writes nothing; a pair of tenant and site without a name in `site_domains` is refused. `erp_client` can read no report.
2. **The link**: `makePage` hands the page `footerSlot`: `/_s/report?lang=<language>` with `rel="nofollow"`, one line in pages.ts, because only there the language and the base meet. In a private link it is `/_s/report?lang=…&version=<id>`, one line in preview-pages.ts. **The token of the private link stands neither in this address nor in the report's page, ticket or row**; pages behind a private link send no `Referer` (headers.ts).
3. **`GET /_s/report`** (`needs: 'open'`): `no-store`, `noindex`, in the site's style, works without script. The page the visitor came from is read from a `Referer` of the same host only, else the front page. It says who gets the report (the operator of the website service, not the company) and what becomes of the e-mail address. It holds no ticket: hidden place fields and the trap `_more`.
4. **Which site answers**: a live one always. A new or paused one only with `version=` of a version of this site that has a private link which has not run out, so that a private link used for a false page can be reported; without it the plain 404. **A stopped, unknown or switched-off one is the plain 404 in every case.** The same is asked again when it is sent.
5. **`POST /_s/report`** through `openDoor` with `{ name: 'report', perAddress: 10 an hour, perSite: 500 an hour, proofAfter: 30, usedBy: 'door' }`. `confirm` shows what was typed again with a button. `goesOn: true`: a site that is only looked at can be reported too. Version, page and section of the ticket must be of this site. Its own cap with `countDoor`: 200 stored reports an hour for a site; above it `too_many`, never "sent". The answer is the same whether it was the first or the hundredth.
6. **Nothing of the sender is stored** but what was typed: whether an address reported this site before today is asked of `countDoor` (one a day, the /56 of an IPv6 address) and kept as `new_sender`. No address, no hash of one, no user agent; no audit row, no event and no log line with the text or the e-mail.
7. **Every state is a page**: to fill in; an error at its field with the typed text kept and the focus led there without script (`autofocus` on the first wrong field, `aria-describedby`, a summary with links); to confirm; thanks; too many (when to try again); the door closed or the database away (nothing was sent, the text is still there, 503). Phone width (360 px), keyboard alone, right to left.
8. docs/contracts/tenancy.md section 3 names the function. The table stays out of the export a customer gets (`PLATFORM_TABLES`); deletion of a tenant removes its rows; restore: `keep`. **The frozen contract** (docs/HOWTO.md, "How to change a frozen contract"): after the change of docs/contracts/tenancy.md run `pnpm contract:record`; fill in `clause`, `reason` ("standing consent of the owner" and what the function is for) and `review` (`autobuild/reports/TWS12S07a.review.md`) in the line it prints and put it at the end of docs/DECISIONS.md. The reviewer's report has to name `docs/contracts/tenancy.md` by its full path.

## Done when

- `pnpm test` of packages/db/test/site-reports.test.ts, packages/db/test/security, packages/db/test/contract and packages/server/test/isolation/ client-functions.test.ts, platform-api.test.ts, definer-temp-types.test.ts passes.
- `pnpm test packages/server/test/sites packages/site/test` passes, with: the link on every page of the examples in three languages; a report from page to thanks without script; each state of point 7 and its status; `door/rules.test.ts` with the new driver; the order test with the new routes; a ticket for another site's version; the 201st report; markup, right-to-left marks and 100 kB in every field.
- **Private links**: a report from the private link of a new, a paused and a live site is stored with `private`; the token is in no answer, address, row, log or event of the run; a link that has run out, a version without a link and a version of another site are the plain 404; a stopped site is the plain 404 with and without `version=`, also when it was stopped between page and sending.
- A case sends a marked text, e-mail and address and searches every table, event, log line and alert of the run: the marks stand in `platform.site_reports` alone, the address nowhere.
- The browser test of the page passes (e2e/site-report.ts, through `pnpm test:e2e e2e/sites.spec.ts`): axe finds nothing in each state, in Chromium, at 360 px and at desktop width, in English and Arabic; the whole way by keyboard alone; no sideways scrolling.
- `pnpm test packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete` passes: a deleted company's reports are gone, and **the export of a company with reports holds none of them**.
- `pnpm test:e2e e2e/sites.spec.ts` passes: the footer changed under it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report's first line is `STATUS: DONE`.

## Lines for docs/DECISIONS.md

- the page `/_s/report` works without script in two steps (fill in, confirm); no script is added to the websites for it.
- private links can be reported too: the link names the version, never the token; a paused or new site answers `/_s/report` only for a version with a private link that has not run out, a stopped one never.
- a report is a row of the platform with `ticket.command` unique, not a change in the company's data; the company is not told of it and it is not in its export.
- "different addresses" is asked of the door's counter; no address and no hash of one is stored with a report.
- TWS1's pages.ts and preview-pages.ts get one line each for the link, since the page's language and version are known only there.

## For the reviewer

You did not see the work and try to break it: a stranger writes into a platform table through the role of the app. Can a report be made to belong to another site, or fill the table? Does any answer tell whether a paused site or a version exists? Where could the token of a private link end up? Read the function's grants and the order of its checks. Go through each state at 360 px, by keyboard and from right to left. **List each changed frozen file by its full path** (`docs/contracts/tenancy.md`). Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You run no whole verify and no package tests: they come after you, on your code. What you change in the code you prove with a case.

## Proving it

- `pg_ctlcluster 16 main start` before any database command; experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member of the client ends with `afterAll(removeSupportStaff)`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run tests.
- **The last proof in one command**: `bash autobuild/handoff/TWS12/side.sh <test paths>` runs the tests as one vitest run with typecheck, lint and check beside it, as the gate does; it takes the place of the single commands under "Done when".
- **Commands side by side** (4 CPUs, 15 GB, one PostgreSQL): split what is slow and does not depend on each other and run at most two heavy parts at once: the tests of packages/db and packages/site side by side, then packages/server/test/sites; each browser test alone. What measures time runs alone. Nothing is dropped, shortened or run less often for it.
- **The large run is not yours.** TWS12S07a, TWS12S07b and TWS12S10 stand on each other and share one whole `pnpm verify` on the last reviewed code (board order 1214); the orchestrator runs it after the review of TWS12S10, alone on the machine (`autobuild/handoff/TWS12/package-tests.sh`), and the gate asks for it by the hash of the code. So what you leave behind is built upon before that run: the tests of this step, typecheck, lint and check have to be green on your own code when you end. Builder and reviewer run neither, and write no line `Package tests:` or `Verify:`. A test elsewhere that your change may turn red you find by following your names (`git grep`) and run by itself.
- Red now and then in a loaded run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, sites/images.test.ts (`picture_broken`, finding TWS1-F3), packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts and inbox/ai/kpi.test.ts KINB9 (by time). Run such a file alone and name it with both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS12S07a: ` (the `- CONTRACT` lines that `pnpm contract:record` prints keep their own form). The report says under `Used:` which existing code or package each thing rests on, and under `For the chain session:` what other tracks must know. No row in autobuild/UI_DEFERRED.md. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes into the final message only, never into a file.

## Out of scope

What staff see of reports, the alarm and the cleaning (S07b), a script for the form, forms of the company (TWS8: its files are not touched).
