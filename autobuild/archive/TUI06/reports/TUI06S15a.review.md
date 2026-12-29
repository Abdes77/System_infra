# TUI06S15a review · Accessibility of the new pages, the scans of every other state, pictures against the boards

One problem repaired (names without a space broke four dialogs and two lists), one test made stricter. One "Done when" number does not hold on this machine today: the browser seconds, see Open.

## Found and repaired

1. **High: a long name without a space made the dialogs unusable and the imports list hard to use.** Repair 6 of the step gave the dialog titles `break-words`, but that class does not let a grid item, a table cell or a button get narrower than its longest word. Seen in Chromium with a name of 84 characters:
   - Dialogs "Archive", "Apply the country rules", "Delete" (import) and "Delete" (data source): title, text and buttons ran out of the box by up to 336 px at 1280 px. At 390 px the words on the buttons were off the screen.
   - Imports at 1280 px: the name lay over the "From" column, and a click on it did not arrive, so the row could not be opened. At 390 px the window was 772 px wide.
   - Companies at 1280 px: the table was 1339 px wide in a box of 934 px.

   Now `wrap-anywhere` in the four dialog titles, in the names of companies, imports and connections in those two lists, in their notices, and in the list of pages that use a data source; the name columns have a least width. The same probe afterwards: nothing leaves a dialog, and no window is wider than 1280 or 390 px. Changed: `imports.tsx`, `imports/ScheduleRow.tsx`, `legal-entities.tsx`, `legal-entities/PackDialog.tsx`, `datasource-editor/Confirm.tsx`, `datasource-editor/DataSourceEditor.tsx`.
   Tests: the four component tests of the titles ask for `wrap-anywhere`; `e2e/a11y/data-in.spec.ts` gives its import, connection and data source such a name and checks on each of its eight visits that the page is not wider than the window. The dialogs' layout itself is held only by the class in the component tests.
2. **Low: `data-in.spec.ts` waited for any import, not its own.** The row is now found by its name.

`docs/DECISIONS.md` has one line `- TUI06S15a review:`.

## Open, not changed

- **Browser seconds: the report says 8.4, I could not reproduce it.** Against a warm stack the builder's version took 9.3 to 10.8 s and the version with my check 8.6 to 10.6 s (8 runs, median 9.5); 10.2 s inside `pnpm test:a11y`; 13.0 to 14.1 s as the first file of a run. My check adds nothing that can be measured. The limit of 9 s is therefore passed on most runs here. About 6 s are the eight scans, the currencies page alone 1.0 to 1.3 s each time. I dropped no scan and left the builder's line as it is; the track's sum (60 s) should count about 9.5 s for this file.
- At 768 px the companies and imports pages still widen the window (1024 and 941 px with the long name). It is the shell's behaviour the step lists under `Open:`; that report names only the Connections page.
- The builder's full `pnpm verify` is from before these repairs. Its log ends with `verify: ok in 1943.3 s`, as the report says. The report names two failed runs before it, each in a file the step does not touch; I did not look into those.

## Checked, no change needed

- The renewal that was refused: `refresh.ts` marks a failure only on a refusal by the vendor or a missing refresh token, and never asks again for the flow `code`; the new words, the reason, "Access until" and "Connect again" follow that. Client credentials and a token without an end stay as they were.
- The twelve states of point 2 are scanned at the lines the report names.
- All 36 pictures looked at; the differences in the table are the ones I see. They show names with spaces, so problem 1 was not visible in them.
- Tables of the track: the ones that scroll by themselves are named regions with the focus, or hold buttons. The table of the last runs did not scroll at 1280 or 768 px.
- Every `page.`, `locator.` and `expect(locator)` statement of `data-in.spec.ts` is awaited; no `waitForTimeout`.

## Frozen contract files

None changed by the step or by this review.

## Not verified

- The connected-account states were not seen in a browser: no connector in the seed has OAuth.
- No full `pnpm verify` and no `pnpm kpi:k6` after the repairs (only class names changed in the app).

## Ran

- A probe of my own in the scratch folder, on a stack I started and stopped: imports, companies, currencies, data sources, their dialogs and edit drawers at 1280, 768 and 390 px with the long name, before and after the repair; no serious or critical axe finding in the states it reached (before the repair the import row could not be opened at 1280 and 768 px).
- Four planted faults, each caught and taken out again: `break-words` back in `ScheduleRow.tsx` (`data-in.spec.ts`: 260 px wider than the window); the refused state also for client credentials, and also for a token without an end (`oauth-accounts.test.tsx`); no `tabIndex` on the errors in `ImportDialog.tsx` (`import-dialog.test.tsx`).
- The plan's `pnpm test ...` list: 562 passed. After the last formatting, the four changed test files again: 160 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` (lint failed once on the format of my change; formatted).
- `pnpm test:e2e e2e/a11y/data-in.spec.ts e2e/money-settings.spec.ts e2e/data-from-outside.spec.ts e2e/extras/csv.spec.ts`: 7 passed (2.2m).
- `pnpm test:e2e e2e/a11y/data-in.spec.ts` alone on a fresh `erp_e2e`: 1 passed.
- `pnpm test:a11y`: 30 passed (5.9m).
- `data-in.spec.ts` with `--repeat-each` 5, 5 (the builder's version) and 5: the times above; once more with time marks, taken out again.

## Read

- `autobuild/steps/TUI06S15a.md`, `autobuild/reports/TUI06S15a.md`, the step's diff, the step's entry in `autobuild/plan.json`, the 36 pictures.
- `packages/server/src/connectors/oauth/refresh.ts`, `apps/client/src/views/settings/oauth-accounts.tsx`.
- In parts: `imports.tsx`, `imports/Runs.tsx`, `imports/ScheduleRow.tsx`, `legal-entities.tsx`, `currencies/Rows.tsx`, `parts/PageFrame.tsx`, `parts/FormDrawer.tsx`, `DataSourceEditor.tsx`, `dialog.tsx` and `table.tsx` of `@erp/ui`, `apps/client/tailwind.ts`.
- `e2e/journey.ts`, `e2e/a11y/scan.ts`; in parts `e2e/helpers.ts`, `e2e/README.md`, `e2e/money-settings.spec.ts`, `e2e/data-from-outside.spec.ts`, `e2e/extras/csv.spec.ts`.
- Not read: the boards in `autobuild/designs/vanyre/mockups/`; the pictures were judged against the sizes the brief gives and the builder's table.
