# TWS3S03 · The question in the page

## Outcome

Every page of a site with `sites.tracking` on holds the question, hidden, in its language and in the look of the site, and a footer link to it. Page and `/_s/c` use the same form. The privacy text says what is kept and for how long. Without the feature not a byte changes.

## Read

- autobuild/SPEC.md, Q45.302, Q45.303, Q45.311, Q45.318; "Contracts of this track" (addresses, `what`)
- packages/site/src/part.ts (`SiteBase`), render/frame.tsx, render/page.tsx, render/kit.tsx (`CatalogText`), css.ts, colors.ts (`SITE_COLOR_PAIRS`), text.ts, parts/legal/topics.ts and index.tsx, locales/en.json, sv.json, ar.json
- packages/site/test/render/frame.test.tsx, read.ts, css.test.ts; packages/site/test/part.test.tsx
- packages/server/src/sites/addresses.ts (`siteBase`), pages.ts (`pageOf`, the key of a kept page), preview-pages.ts; packages/server/test/sites/keep.test.ts
- packages/server/src/sites/door/request.ts (`DOOR_FIELDS`)
- tools/kpi/sites/lib.mjs, kws1.mjs and kws2.mjs (how they render)
- autobuild/designs/vanyre/ only for tone; the look is the site's own variables

## Owns

- packages/site/src/render/consent.tsx (new); part.ts, render/frame.tsx, render/page.tsx, css.ts, index.ts, parts/legal/topics.ts, the three catalogs in packages/site/locales; the tests beside them (test/render/consent.test.tsx new)
- packages/server/src/sites/addresses.ts and pages.ts (item 5 only), packages/server/test/sites/keep.test.ts and app.test.ts (added cases)
- tools/kpi/sites/lib.mjs, kws1.mjs, kws2.mjs only where they must switch the question on; docs/DECISIONS.md (end)

## Interfaces

1. `SiteBase` gets one member: `visits: 'on' | 'link' | null`: the question, the module and the footer link; the footer link alone (the mode `pages`); nothing. `siteBase()` sets null unless told; a preview is always null. `ConsentForm({ input, answer })` and `renderConsentPage(...)` are exported for S05: the first is the form, the second the whole page `/_s/c` with the site's frame, the present answer in words, and what the door asks for (hidden fields, the unseen trap `_more`, never a ticket but the one a `confirm` gave).
2. **The form** posts to `own('c')`. Buttons: `name="what"` with `all` ("Accept"), `none` ("Refuse"), and "Choose", a `<details>` whose summary looks and works like the two buttons, with two unticked boxes `stats` and `ads` and a button `what=chosen`. The three have one class, one size, one colour pair and stand on one line where there is room. The box for advertising says that it needs the first.
3. **In the page** it is a `<section hidden data-module="visits" role="region">` with a heading as its name, the last thing before the footer in the document, laid over the lower edge by the style sheet; nothing under it is blocked, the focus is not moved, and no `role="dialog"`: the page stays usable. The footer link `own('c')` has the id the module finds it by. Every page with `visits: 'on'` loads the script.
4. **Texts** in `en`, `sv` and `ar`, short, without a reason to feel bad about refusing: heading, one sentence on each purpose, how long, where to change it; a link to the privacy page where the site has one. The texts of the page `/_s/c` too: the present answer in each of its forms, "your browser asks sites not to track you, so nothing is kept; you can still allow it for this site here" (shown with the buttons when the signal is there, in the section and on `/_s/c`), "allowed for this site, although your browser asks not to be tracked", "other words came with the same form, please look and send again", saving, saved, try again later (`too_many`, 503), the question of the door, and `site_presentation_only`.
5. `pages.ts` works `visits` out from `sites.tracking` and the mode, and the key of a kept page gets it. Two sites, or one before and after the switch, must never share a page.
6. **Privacy text**: one entry `visits` in `PRIVACY_TOPICS`, shown when `base.visits` is not null: what is kept (pages, parts seen, how far, clicks on links, forms begun and sent, never what is typed), the two cookies by name with their time, page views 25 hours at most, 90 days and 400 days for visits, 25 months for the answer, that nobody else gets it but, with a yes to advertising, the platform whose advertisement was clicked; that in some countries nothing is asked and how to refuse there; taking it back. `legal.base.others` stays true.
7. Size: the style sheet, the page and the script stay within the limits KWS1 and the tests hold. No `style` attribute, logical directions, only the site's colour pairs.

## Done when

- `pnpm test packages/site packages/server/test/sites/keep.test.ts packages/server/test/sites/app.test.ts packages/server/test/sites/preview-pages.test.ts` passes: with `visits` null the bytes of every example page are those of before (compare hashes taken before the change); with it on: hidden, in each language, right to left, a missing language marked; the same bytes for two visitors; the catalogs have the same keys.
- `pnpm build:site-script` and `KWS_STEP=TWS3S03 node tools/kpi/sites.mjs --only KWS1,KWS2 --gate` exit 0, with the question shown in KWS2 in both directions, at 390 and 1,280 px, "Choose" open and closed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass. The report has the line `NOT FROM BLOCKS: the question and /_s/c: a public page of a customer's website, drawn by @erp/site, which keeps its own part system (design 60, "Not in this part")`, and the English and Swedish texts in full, for the owner.

## Lines for docs/DECISIONS.md

- the question stands hidden in the page and is shown by the script: one markup for it and for `/_s/c`, no texts in the script.
- advertising can be chosen only together with statistics: without an identifier nothing can be passed on.

## For the reviewer

You did not see the work and try to break it. Is refusing as easy as accepting: by eye, by keyboard, with a screen reader's order, at 320 px and 200 % zoom, in Arabic? Does a word promise more than the spec keeps? Can a document of a hostile tenant cover, rename or imitate the question or the footer link? Did a page without the feature change by one byte?

## Out of scope

What the script does (S08), the routes (S05), the texts of the reasons in the app (S13).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S03: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S03 TWS3S04 TWS3S05`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
