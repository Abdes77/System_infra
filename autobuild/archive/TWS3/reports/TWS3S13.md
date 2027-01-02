STATUS: DONE

# TWS3S13: the screen *Website visitors*, and words for the refusals

The screen was built and reviewed by chain F and merged into this branch (orders 1629, 1636). It is **taken over from autobuild/reports/TWS3S13F.md** (review: TWS3S13F.review.md) and was not built again. The texts of the refusals (`siteReason`, reasons.test.ts) were built by S16.

NOT FROM BLOCKS: Website visitors: `packages/module-registry` is there, but holds no view of a website's figures; one needs a procedure `views.*` in packages/api-contract and a declaration in the registry, both closed to this step, and no block draws sums that belong to two different stretches of days with their reasons beside them.

## New in this step

1. `tools/checks/blocks-first-allow.json`: the line of `client /websites/visitors` (the text of TWS3S13F.md, "For the join"), `ceiling.route` 74 to 75.
2. `ForgetDrawer.tsx`: the question before forgetting shows the e-mail addresses and phone numbers of the chosen record (fields of the kinds `email` and `phone`, read by `useRecord`, so hidden fields are not there) and links to the record in a new tab (`useRecordOpener`). While it reads, when the read failed and when there is neither, it says so; `RecordPicker` is unchanged. Five texts (`sites:visitors.forget.reading|unread|noContact|open|noPage`), `pnpm i18n:test-language` run.
3. Tests: two records of one name, a hidden address, no address and no phone, loading, failed read, no page for the record; two lines in `e2e/site-visits.spec.ts`.
4. Two rows in autobuild/FINDINGS.md (TWS3-F2 `Table` takes no keyboard focus in some browsers; TWS3-F3 a clock ahead gets `in_future`).

## Done when

- **The browser test shows the visits, passes axe, *Forget a visitor* works for a lead with an outcome made in the database:** `pnpm test:e2e e2e/site-visits.spec.ts`: `1 passed (1.4m)` on the final test file. The one later change of the page is the formatter's line breaks. The added lines are two `expect`s; the seconds they add were not measured.
- **Unit tests:** `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/sites/reasons.test.ts packages/server/test/shell packages/i18n`: 13 files, 224 tests passed; after the formatter the page's file again, 39 passed.
- **`pnpm test:a11y`:** not run by me; the orchestrator runs it. This page is not in its list (the suite has no time left, TWS3S13F.md): its axe scans are in the browser test, which passed.
- **`node tools/verify.mjs --only typecheck` / `lint` / `check`:** all `ok`. `blocks-first ok: to convert: route 75 ...`.
- **Pictures** (not committed): `.tmp/TWS3S13-figures-wide.png`, `.tmp/TWS3S13-figures-390.png` (a website with few visits), `.tmp/TWS3S13-question-wide.png`, `.tmp/TWS3S13-question-390.png`.

Tried once in the real app, with temporary lines in the browser test that were taken out again: a record of the kind `item` with an address and a phone showed both in the question, the link opened its page in a new tab, and axe passed on the open question.

## Used:

`useRecord` and `useRecordOpener` of `@erp/blocks` (the read of one record and the address of a record, as `RecordChip` uses them). For the screen itself see TWS3S13F.md, "Used". Nothing copied, no package added; nothing searched outside (product code only).

## Deviations:

- A link to the record exists only where a page the person can open shows its kind: the app has no other address of a record. Else the question says so in words. In the workspace `gallery` a lead has no such page, so the browser test sees that text (docs/DECISIONS.md).
- "Yes, forget" stays usable while the record is being read or could not be read (docs/DECISIONS.md).
- The other deviations of the screen are those of TWS3S13F.md.

## Skipped:

No live check. Not run, as ordered: `pnpm verify`, `pnpm test:a11y`, the package tests, the KPIs, GitHub.

## For the chain session:

TWS3S13F.md, "For the chain session", point 1 (the allow line) is done here; point 3 is the finding TWS3-F3.
