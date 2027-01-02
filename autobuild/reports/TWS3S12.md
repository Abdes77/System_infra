STATUS: DONE

`siteVisitors.figures` tells how a website was used, and `siteVisitors.forget` forgets the visitors behind a record. No two answers of `figures` differ by 1 to 4 visits in anything but the numbers of visits and views. `staff.sites.get` now tells the visits of a website.

## Done when

1. **The step's tests.** `pnpm test packages/server/test/procedures/site-visitors.test.ts packages/server/test/billing-stage packages/api-contract/test packages/server/test/assistant packages/i18n`: exit 0, `Test Files 80 passed (80)`, `Tests 3297 passed (3297)`. `pnpm test packages/server/test/isolation/procedures`: exit 0, `Test Files 3 passed (3)`, `Tests 1605 passed (1605)`; B's site and B's record are each swapped in alone, and the world gives both companies visits, a visitor and an outcome.
   - **Counted by hand**: two versions and one that is gone, a page that is gone, every basis of an answer, the first and last moment of the days, the days beside them, another site.
   - **0, 4 and 5 visits**; 201 pages (200 and `more`); days that make no sense; another company's site.
   - **Two questions**: a day with one visitor is told neither by asking with it, without it, nor from the other side. 80 questions at different times over 50 days, all pairs compared: 0 or at least 5 visits apart.
   - **One question asked again**: today, and a day with a page view that waits, is not told of.
   - **forget**: a lead with outcomes at two sites (2 visitors, proof, audit row, event; a stranger's visitor stays); 0; a viewer, sales and limited role; a role that reads no deals, one that reads some, one that reads deals without their name and amount; a deleted record, one of B, one of another type, no id at all, each the same answer byte for byte; a support session, a preview, an API key; the feature off.
2. `pnpm contract:export` and `pnpm api:openapi` ran (`v1.json` is unchanged: neither is public). `node tools/checks/assistant-actions.mjs`: exit 0, `422 procedures have a row`. `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (28434 of 28434 matrix cases pass, 0 fail`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

**What else the change can reach**: packages/server/test/isolation (whole), packages/server/test/sites, packages/server-admin/test/sites and export-delete, packages/api-contract-admin, procedures/sites and site-domains, apps/admin/test/sites-one, tools/api, tools/contract, tools/checks: 8,941 passed, 1 failed. The failure was the isolation entry of `sites.forget`, which counted every outcome of A (Deviation 5). After its correction jobs.test.ts and isolation/sites.test.ts passed twice (132 tests each). The long list was not run again as a whole.

**Broken on purpose**, and put back: 17 changes of figures.ts and site-visitors.ts. 16 turned a case red. One did not (a group beginning with its first visit and not the day after the last group); that rule was then changed and has cases, and the opposite now turns red. With `sites.forget` broken, its corrected isolation entry still fails.

**Measured** on `erp_test`, 10,002 websites of one company and about 5 million rows of `site_days`, five times each:

| Question | ms |
| --- | --- |
| `visitsOfSites`, 50 websites, 30 days | 4 to 11 |
| `visitsOfSites`, all 10,002 | 187 to 493 |
| figures of a large site (750 rows a day, three years, 200,000 answers), 30 days | 109 to 124 |
| the same, 366 days | 510 to 711 |
| figures of a site with one visit a day for three years, 366 days | 103 to 114 |

The first writing read the whole table for each question of 30 days (about 300 ms, growing with every company's rows). The question for the last group's end now stands alone, and the plans of the statements on `site_days` and `site_consents` use an index.

## Used:

`forgetVisitorsOf`, `readSite`, `siteAnswer`, `onlyThePerson`, `dayOf`, `commitChange`, `localizedTextSchema`, `siteRowId`; in tests `busyVisitor`, `placesOf`, `tell`, `foldAll`, `smallDoc`, `supportSession`, `keyFor`. Nothing was searched outside and no file was copied: everything here is this product's own.

## Deviations:

1. **5 visits in the chosen time are not always enough.** The brief tells everything from 5 visits on; then a question with one day more, or the same one an hour later, tells of a single visitor. Everything but `totals.visits` and `totals.views` is told of whole groups of days with at least 5 visits, the same for every question, and only of days that are over and wholly counted. So `tooFew` can be true with 5 visits or more: today's alone, or parts of two groups. Under 5 it always is.
2. **One more member in the answer**: `told`, the first and last day of those groups, or null. Without it the sums would not add up to `totals.visits` and nobody could say why. `title` and `versionNumber` are null for a version that is gone.
3. **Three statements on `site_days`**, not one: the last group's end, the days, the sums. None is asked once for each page or day.
4. **The staff's `visits`.** `addSiteMeasures` counts requests and errors and has no `visits`; the null that waited for this track is `sums.visits` of `staff.sites.get`, for one website. `visitsOfSites` takes a list and answers it in one question, and detail.ts asks it for its one. The staff's list reads platform tables only and has no such figure, so none was added. Null stays "not known" when nobody was counted in the 30 days.
5. **Files outside "Owns"**: procedures/sites.ts (`onlyThePerson` is exported), sites/index.ts (one export), server-admin/src/sites/detail.ts with its test, a comment in api-contract-admin/src/sites.ts, sites/staff-attacks.test.ts (its list of procedures about websites has `siteVisitors` too), and isolation-jobs/sites.ts: the entry of `sites.forget` took every outcome of A for its own; the world now gives A another, so it names the page of its own one. What it asserts of that one is unchanged.
6. A browser's signal that took a yes back counts as a no, and `on_request` as no answer.

## Skipped:

None.

## For the chain session:

- **TWS3S13**: the screen must say of which days the details are (`told`), and its words for `tooFew` must be true also for a busy site asked about today alone. Codes at the path `to`: `in_future`, `invalid_range`, `too_long`.
- **TWS13**: a new member of the answer is read for `told`, never for the chosen days; the head of figures.ts says why.
- **Still to be learned**: the exact numbers of visits and views of any day, today included, which the brief asks for; whoever asks every minute sees when one more came. And an outcome whose job runs late is added to a day already told: one more `via`, with nothing of a visit.
- docs/ARCHITECTURE.md, in the part "Report this site" of TWS12, still says that nothing counts visits and that `staff.sites.get` says `visits: null`. The new row of section 10 says what holds; the old sentence is another track's and was not rewritten.
- `autobuild/state.json` was changed before this step began and was not touched by it.
