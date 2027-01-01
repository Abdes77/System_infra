STATUS: DONE

Package tests: exit 0 (one run for TWS12S07a, TWS12S07b, TWS12S10; GitHub run 53135157114, its second attempt, red in the first: tests (1), verify, commit 81603b4b1638b09ecebecb1e131850ff5feac10f; code 7c2e5271728d18d74b614871; autobuild/handoff/TWS12/runs/TWS12S10.verify.json)
Verify: exit 0 (one run for TWS12S07a, TWS12S07b, TWS12S10; GitHub run 53135157114, its second attempt, red in the first: tests (1), verify, commit 81603b4b1638b09ecebecb1e131850ff5feac10f; code 7c2e5271728d18d74b614871; autobuild/handoff/TWS12/runs/TWS12S10.verify.json)

Joined: built on the second machine, claude/final-build-tws12-b 212b55cbffbbb73b1424e48489ec2aa92fb3bfa0 (with the commits below it: 2fb4ea2bcc4831a9404fac699795ac9cd3168d69), session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on 0276e580fd7ab954ef97dc5568daf52595541945

# TWS12S07a · "Report this site": the public way in

Built on the second machine, on 4d94fcfd.

## Done when

`bash autobuild/handoff/TWS12/side.sh` with `packages/db/test/` `site-reports` `site-states` `door-marks` `security` `contract`, `packages/server/test/` `isolation/` (`client-functions`, `platform-api`, `definer-temp-types`, `jobs`, `sites`) `sites` `procedures/sites` `email/union`, `packages/site/test`, `packages/i18n/test`, `packages/server-admin/test/` `restore/outside` `export-delete` `sites` `fleet` `coverage` `gate/gate` `overrides/no-record-data` `tenant-access` `staff-roles/matrix` `lifecycle`, `packages/api-contract-admin/test`, `tools/kpi/test/` `site-report-page` `sites` `kws9`
→ `Test Files 174 passed (174)`, `Tests 6998 passed (6998)`, lint exit 0, check exit 0, typecheck exit 1: one type was imported from the wrong entry in a test helper. Only imports and types of three test files changed after that; then typecheck exit 0 and the files they touch passed again: `Test Files 8 passed (8)`, `Tests 213 passed (213)`.

1. **The link** stands in the footer of every page of the three examples in each of their languages (Swedish, English, Arabic); in a language without a catalog it is English and says so; behind a private link it names the version and nothing of the token (`packages/server/test/sites/report.test.ts`, "the link").
2. **From the page to the thanks without script**, through the real site app, the real door and the real counters: form, question, thanks; the stored row is compared whole. Pressed twice: one report and the same answer. Pressed within two seconds: asked once more, and the page says that nothing was sent. "Change" leads back to the filled form.
3. **Each state and its status**: 200 form, question, thanks; 422 with the error at the field, the focus on the first, `aria-describedby` and a list of links; 403 and 413; 429 with `Retry-After`; 503 for the door closed, the counters away, and the table whose answer was lost after it had stored (pressed again: still one report).
4. **Which site answers**: a live one; a new or paused one only for a version with an open private link; a link that ran out, also between page and sending, a version without a link, of another website or another company, a stopped site with and without `version=`, also stopped between page and sending while the gate still remembers it as live: the plain 404, byte for byte that of an unknown address.
5. **Limits**: the eleventh of an address in an hour; the 201st of a site, from any address, is never "sent"; another site is not touched.
6. **Nothing stands anywhere else**: a marked text, e-mail and address, sent through a private link, are searched in every table of `platform`, `auth`, `staff`, `jobs`, `feed`, `hosting` and the company's own rows of `tenant`, in every console line and error report: the marks stand in `platform.site_reports` alone, the address and the token nowhere. No alert rule reads reports before S07b.
7. **Hostile input**: markup in every field is text on every page and is stored as typed; 100 kB in each field is a 413 page; direction overrides and control characters are taken out, the marks that order Arabic and Latin stay.
8. **Chromium** (`tools/kpi/test/site-report-page.test.ts`): twelve states at 360 and 1,280 px in English and Arabic, axe with the rules KWS2 switches on: nothing found, no sideways scrolling; the whole way by keyboard alone with scripts off.
9. **The table and its function** (`packages/db/test/site-reports.test.ts`): no privilege for `erp_client`; one command once, also eight at once; a tenant and a site that are not one another's are refused. Export, deletion and restore: `packages/server-admin/test/export-delete`, `restore/outside.test.ts`.
10. `pnpm test:e2e e2e/sites.spec.ts`: 1 passed. It now also reports the website on a phone, with axe over the form, the error, the question and the thanks.

After the independent review (`TWS12S07a.review.md`, four repairs): the step's list without the Chromium test 147 files, 6385 tests passed; then `report`, `order` and `door/rules` again 77 passed, the Chromium test 3 passed, `e2e/sites.spec.ts` 1 passed, typecheck, lint and check exit 0.

## Deviations:

- **preview-pages.ts is unchanged.** The addresses of a private link already say that they are one (`preview`) and which version they show (`version`), so the one place in `makePage` makes both links.
- **No `apps/site/server/routes/report.ts`**: the two routes are `REPORT_ROUTES` of `@erp/server/sites`, as `BASE_SITE_ROUTES` are, so that the order test and the tests of the step ask the same ones. `routes/index.ts` has its entry.
- **`packages/site/src/index.ts` has two lines**: `siteText`, and `dirOf` of `@erp/i18n/text`, which `packages/server` may not import (ARCHITECTURE section 2).
- **The page carries its style inside**, allowed by its hash. The style sheet of a site that is not live lies behind the token of its private link. Such a page uses the fonts of the system.
- **After a ticket was used and something failed**, the page keeps the used ticket, so pressing again is the same report. The words of the page say "could not be taken right now", not "nothing was sent": nobody knows whether the table stored it before the line broke.
- **Tests of others that changed with the footer or the routes**: `preview-pages.test.ts` (every address lies below the link, but exactly one, the report's), `order.test.ts` (the two routes stand in its list; GET and POST share an address), `packages/site/test/render/text.test.ts` (the keys `report.*` are used in `report-page.tsx`), `e2e/sites.spec.ts` and `e2e/db.ts`.
- **`site-report-page.test.ts` leaves its cases out where there is no Chromium**: GitHub's job for `pnpm test` has none. Its browser job runs the e2e part.

## Skipped:

Nothing of the brief.

## Used:

`openDoor`, `countDoor`, `doorRefusal`, `readForm`, `senderOf` (TWS18); `mayBeShown`, `readDoc`, `findPage`, `pagePath`, `contentPolicy`, `notFound`, `YES_HOLDS` (TWS1); `siteCss`, `siteText`, `isCleanText` (`@erp/site`); React as in the mails; axe-core and Playwright (development only). No new package.

## Found, not repaired:

- The report of a page that an experiment showed names the live version, not the one the visitor saw: the link of a public page carries no version.
- `node tools/checks/frozen.mjs --reviewed` names nothing of this step; here it fails on old lines whose merge commits this clone does not have, and on the review of S04, which stands on the other branch.
- `new_sender` is asked before the row is stored. When storing fails, the next try of that address counts as known.

## For the chain session:

- Migration 4565 is used. `platform.site_reports` is empty until the release; staff see nothing of it before S07b.
- The site app needs `SITES_SIGNING_KEY`; without it the page says that reports cannot be taken (503).
- A flagged version behind an open private link can be reported although the link itself opens nothing any more.

## HANDOVER

S07b: `state`, `done_at`, `done_by` (both or neither) and `note` (only when done) are there, with indexes for the list by state and by site. Three open rows with `new_sender` in 24 hours are the alarm. `DOOR_RULES` now has its first line; every new endpoint is tested against `report` by `door/rules.test.ts`.
