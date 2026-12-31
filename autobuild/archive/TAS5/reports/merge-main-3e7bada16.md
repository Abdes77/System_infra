STATUS: DONE

# Repair after the merge of origin/main 3e7bada16 (TS9C) into track TAS5

Two tests were red after the merge. Both held an expectation the other track could not know; no product code was wrong and none was changed.

## 1. `print-stays-live: no caller of exportAccess but the report export gives it a fourth argument`

`packages/server/test/print/stays-live.test.ts` (TS9C) lists every call of `exportAccess` under `packages/server/src` with its number of arguments. Three callers of TAS5 were not in the list.

They stay on live data, read in the code:

| Caller | Arguments | What it does with the store |
|---|---|---|
| `packages/server/src/share/copy.ts:136` | 3 | builds the PDF of the screen (`buildPrint`) |
| `packages/server/src/share/send.ts:254` | 3 | asks only `store.allows` (`mayExportTypes`), reads no row |
| `packages/server/src/procedures/screens-shared.ts:187` | 3 | asks only `store.allows` (`mayExportTypes`), reads no row |

- Stored totals: `exportAccess` (`packages/server/src/print/access.ts:53`) passes `rollups` to the store only when the fourth argument says so. No file of `packages/server/src/share` or `packages/server/src/print` makes another store.
- Reporting copy: a handle reads it only when made with `{ copy: 'reporting' }`. In the product that is `reports/export.ts:397` and `procedures/csv.ts:309` only. The send job uses the handle of the job runner (`packages/jobs/src/run.ts:323`), without that option. `makeScreenCopy` passes no `dataAsOf`.

Changed: `packages/server/test/print/stays-live.test.ts:249`, `:251`, `:252`, the three files with `[3]` each. The comparison is still `toEqual` on the whole list, so a new caller or a fourth argument fails as before.

## 2. `screen.chart > names the currency alone without a title, and the time once at the end`

Main changed the text `reports:asOf` from "As of {time}" to "Figures as of {time}" (`packages/server/src/print/locales/en.json:26`, commit 6fed2eb905, step TS9CS01). It is on purpose: `docs/DECISIONS.md` line TS9CS01 and the table "The two times in a file" in `docs/ARCHITECTURE.md` name it, next to the other line "Data as of". `screen.figure` and `screen.chart` print the line through the shared `frame`, so they have the new words without a change.

Changed: `packages/print/test/report/screen.test.ts:257-258`. The test now compares all lines at once with the exact last line `Figures as of Mar 5, 2026, 10:30 AM`; before it took any line that began with "As of". Still five lines, one time line, at the end.

Other places of TAS5 with the old words: none in `packages/print/src/report/screen.ts`, `packages/server/src/share`, `packages/server/test/share`, `packages/server/src/print/locales` or the section "Sharing a screen (track TAS5)" of `docs/ARCHITECTURE.md`. The line TAS5S02 of `docs/DECISIONS.md` speaks of the "as of" line in general and stays true.

## Commands

| Command | Exit |
|---|---|
| `pnpm exec vitest run packages/print/test packages/server/test/print packages/server/test/share --reporter=dot` | 0 (76 files and 1,571 tests passed; 1 skipped: `print/kpi.test.ts`, which runs only with `KA1_RUN`) |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |

The full `pnpm verify` was not run here.

Deviations: none.
Skipped: none.
