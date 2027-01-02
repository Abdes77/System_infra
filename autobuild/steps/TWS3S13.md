# TWS3S13 · The screen *Website visitors*, and words for the refusals

## Outcome

An admin of a company with `sites.tracking` opens *Website visitors* in the menu and sees, for one website and a time, how it is used, and can have a person forgotten. Every refusal a website procedure can give has words in the catalog, ready for the screens other tracks owe.

## Read

- autobuild/SPEC.md, Q45.316, Q45.317, "Out of scope" (part 60); autobuild/RULES.md, builder rules 16 and 17
- docs/HOWTO.md: "Add a screen to the shell" (1 to 3), "Blocks first", "Add a settings page with a form drawer"
- packages/api-contract/src/contract/site-visitors.ts and sites.ts; packages/server/src/procedures/sites.ts (`siteAnswer`), packages/server/src/sites/store.ts (`SiteStoreErrorCode`), sites/images.ts (`SitePictureErrorCode`)
- as patterns: apps/client/src/views/settings/usage.tsx, apps/client/src/views/settings/parts/ PageFrame.tsx, FormDrawer.tsx, problem.ts; apps/client/src/screens/settings.usage.tsx; packages/blocks/src/fields/FieldInput.tsx (choosing a record) and what `@erp/blocks` exports of it
- packages/i18n/src/init.ts (`NAMESPACES`), locales/en.json; autobuild/designs/vanyre/ (list, detail, colours); packages/server/test/shell/entries.test.ts, registration.test.ts

## Owns

- e2e/site-visits.spec.ts and e2e/db.ts (from S14: the part on the admin page could not be tested before this screen exists)
- apps/client/src/views/websites/ visitors.tsx and its parts, reason.ts (new), apps/client/src/screens/websites.visitors.tsx (new)
- packages/server/src/procedures/site-visitors.ts (the shell entry only), packages/server/test/shell/entries.test.ts
- packages/i18n: namespace `sites` in init.ts and locales/en.json, what `pnpm i18n:test-language` writes
- apps/client/test/website-visitors.test.tsx, packages/server/test/sites/reasons.test.ts (new); docs/DECISIONS.md (end)

## Interfaces

From the steps before: THIS WINS over the rest of the brief (orders 1629, 1636, 2 January 2027). The screen is built and reviewed by chain F and merged into this branch: reports autobuild/reports/TWS3S13F.md and TWS3S13F.review.md. Do not build it again. Left for this step: **(1)** in tools/checks/blocks-first-allow.json the line quoted under "For the join" of TWS3S13F.md, after `client /signup/done`, and `ceiling.route` set to the number of lines that name a track (docs/HOWTO.md, "Blocks first"; expected 75). **(2)** In ForgetDrawer.tsx: two leads of one name cannot be told apart before one is forgotten, and forgetting cannot be undone. The question before it is done names the chosen record beyond doubt: beside its name the e-mail address and/or the phone of the record, as far as the signed-in person may read them (read through the existing client call for one record, which already leaves out hidden fields; the kinds of the fields decide, never the name of a module), and in every case a link that opens the record itself in a new tab. While that is loading or when it failed, the question says so in plain words and still has the link; with no address and no phone it says that the record should be opened and looked at first. RecordPicker is not changed. Texts in the catalog, `pnpm i18n:test-language`. Tests: two records of one name, a hidden address, no address, failed loading. If this is not small, leave it out and say so in the report. **(3)** the other two notes of the review (`Table` of `@erp/ui` takes no keyboard focus in some browsers; a device whose clock is ahead gets `in_future`) as rows in autobuild/FINDINGS.md, found by TWS3S13F. **(4)** autobuild/reports/TWS3S13.md: first line `STATUS: DONE`, what was taken over from TWS3S13F.md (say so), with its `NOT FROM BLOCKS:` line, and what is new. Besides the files of "Owns", tools/checks/blocks-first-allow.json and autobuild/FINDINGS.md are yours. "Done when" holds; the accessibility suite is run by the orchestrator. The reviewer judges the reason of the allow line and what is new here; the screen itself has had its independent review, whose findings he spot-checks against the code.

From the steps before: the screen shows `billing:readOnly.refused` for `TENANT_READ_ONLY`, as the other settings pages do, and says what a missing right means (review of S16).

From the steps before: from S12: `siteVisitors.figures` has one member more, `told`: the first and the last day the details cover, or null; the screen shows it in plain words. `tooFew` can be true with 5 visits or more, because details cover only fixed groups of finished days with at least 5 visits each, so that nobody can find one visitor by subtracting two answers. The screen never works out or hints at what was left out.

From the steps before: from TWS12: write the ONE text for the refusal `rate_limited` of the websites, true for a wait of a minute and for one of an hour ("You did this too often. Please wait a little and try again."), among the reasons of Q45.317. Look whether main has texts for some `site_*` codes by now; those stay as they are.

1. **The entry**: key `website-visitors`, place `menu`, group `admin`, icon `globe`, route `/websites/visitors`, feature `sites.tracking`, right `customize`.
2. **What it shows**, from one call of `siteVisitors.figures`: a choice of website (hidden with one) and of the last 7, 28 or 90 days; one sentence with whom the figures leave out (`answers`); the totals; **one table by page and version**. With `tooFew` the totals and a sentence why there is no more. Nothing opens further: what more is wanted comes with TWS13.
3. **Forget a visitor**: a drawer that says what will happen, a choice of record type and record, a question before it is done, and the answer with the number; 0 says that no visit belongs to this person.
4. **The words** are built by S16 already (`siteReason`, reasons.test.ts); use them. What it was: `sites:reasons.<code>` for every code of Q45.317, one or two plain sentences that say what to do next. `siteReason(error)` gives the key, or the general one for a code it does not know. reasons.test.ts takes the codes from the types and from every reason `siteAnswer` can raise, so that a new code without a text turns it red; `site_not_a_person` is left out with its reason.
5. **Blocks first.** Part 60's module views are not in this branch (`packages/module-registry` is missing), and no block of today reads a procedure of a module. So this is a hand-coded page made of the parts of `@erp/ui`, and the report has `NOT FROM BLOCKS: Website visitors: no block reads a module's view before TBLK2, TBLK5 and TBLK6`. If `packages/module-registry` is there when you begin (main was merged), build it as a standard page of blocks instead.
6. States: loading, no website, no visit yet (says what must be on), error with `siteReason`, no permission. Phone width, keyboard, screen reader; numbers and days by the language of the person; logical directions; colours from tokens.

## Done when

- In `pnpm test:e2e e2e/site-visits.spec.ts` the page *Website visitors* shows the visits of that test, passes axe, and *Forget a visitor* works for a lead with an outcome made by a helper in the database. The workspace of the test is `gallery`. Add as few seconds as you can: the whole browser suite stands at about 2,397 of its 2,400 s.
- `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/sites/reasons.test.ts packages/server/test/shell packages/i18n` passes: each state, one call for each choice, a refusal in words, `forget` with its question and its outcome, a role without the right.
- `pnpm test:a11y` passes with this page in its list, or, if the suite's time does not take it, the page's own axe case runs in S14's browser test and the report says so. No limit is raised.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass. Two pictures of the page (wide and 390 px) lie in .tmp/ and the report names them.

## For the reviewer

The gate of this step also asks GitHub for the whole green run of the steps before it (TWS3S14 TWS3S15 TWS3S12) by autobuild/handoff/TWS3/github-green.sh, in place of a local `pnpm verify` (order 1574). Read that script and autobuild/SPEC.md, "Shared runs": can it ever say green for other code, or for a run that was not whole?

You did not see the work. Would the page mislead somebody: a figure of tracked visitors read as all visitors, a version mixed with another? Open it with no site, one site, a year of data, in the test language and right to left. Is there a piece that `@erp/ui` or a block already has? Rule 17 is yours to apply. Do the words tell a person who knows nothing of the code what to do?

## Out of scope

*Your website*, *address* (their texts are ready here), what the site brought (TWS13), a panel on the record.

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S13: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

**This paragraph wins over what follows (2 January 2027, order 1574 and the order of steps S16, S17, S13).** Here only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S13` (the accessibility suite); everything else by GitHub's whole run on the commit that closes this step.

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): **From 2 January 2027, order 1574:** a whole green run of GitHub on the commit that closes TWS3S16 stands for `pnpm verify` and the package tests; the gate of TWS3S17 asks GitHub for it (autobuild/handoff/TWS3/github-green.sh) and does not close before. Here runs only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S13 TWS3S16`, the KPI commands of these steps. Instead of: `bash autobuild/handoff/TWS3/after-review.sh TWS3S13 TWS3S16`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test:a11y`
  - `pnpm test packages/i18n packages/ui packages/blocks packages/builder packages/runtime packages/api-contract packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
