# TIMPSBS02 · Screen: progress and report

## Outcome

The same page shows a load at work and, at its end, what became of every row, with the skipped rows to download.

## Read

- autobuild/specs/TIMPSB/SPEC.md; the design section 7 (row Progress and report), 5.5; reports/TIMPSBS01.md; packages/api-contract/src/contract/intake/report.ts
- apps/client/src/views/settings/data-imports/**; e2e/README.md; e2e/extras/csv.spec.ts; packages/runtime (how a notice's link opens a page); packages/server/src/notifications/kinds.ts

## Owns

- apps/client/src/views/settings/data-imports/report/** (new); the namespace `dataImports.report`; apps/client/test/data-imports-report.test.tsx, e2e/extras/data-imports.spec.ts (new); the `link` of the two notice kinds

## Do not change

- The build choice of S01 (blocks or page); other specs; any time limit of the browser suite.

## Interfaces

- **Progress**: rows done of all, the table at work, cancel with a question. Followed with `useActiveRun` of the frame, no polling of its own; it goes on after a reload.
- **Report**: per table source against created, updated, unchanged, skipped; sums beside each other, "not known" for null; reasons in words with their rows; what had no home; download of the skipped rows over all pages of `report.skipped`, with one sentence on how to correct the file and a link "correct and send again" to the step `files` (TIMPSC). `rows_gone` in words. A run undone says so.
- The two notices link to `/settings/data-imports?project=<id>&run=<run id>`.
- One browser walk of at most 25 s: from `e2e/extras/data-imports-helper.ts` (TIMPSC): preview, confirm, load, report, download. Another one with axe (`e2e/a11y`) only if the suite asks each page for it.

## Done when

- `pnpm test apps/client/test/data-imports-report.test.tsx apps/client/test/data-imports-preview.test.tsx packages/i18n packages/server/test/notifications` passes: every end of a run (done, failed with each code, cancelled), a null sum, more than one page of skipped rows
- `pnpm test:e2e e2e/extras/data-imports.spec.ts` passes; no `waitForTimeout`; the report has `Browser seconds: <n>`
- `pnpm kpi:k6 --gate`, typecheck, lint and check pass; the report has `Verify: exit 0 in <s> s`
- The reviewer opens the pictures of the walk (desktop and phone, both locales) and plants a run code without a text

## Out of scope

- The undo button (TIMPS2's row).
