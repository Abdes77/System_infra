# Review of TIMPVNS07

Two problems found and fixed. No row was lost or handed on twice in anything tried.

## Problems

1. **A cell that was wrong without a count (medium).** `itemsOf` in `packages/server/src/intake/sources/notion.ts` follows a cut list over several calls. When the list grew shorter between two of them (130 links shown as cut, 100 read, then an edit left 40), the vendor's next page is empty and ends the list. The 100 were taken for the whole list: the cell held links that no state of the row has as its list, and the notice `values_cut` was removed. Now a last page that is empty although more was promised leaves the gap, so the cell stays cut at 25 and counted. Test: `cut values`, "a list that grows shorter between two of its pages leaves the gap".
2. **`differ` was not set back by a page that agreed (low).** When the groups of columns agreed but a cut value could not be had, the same place was given again with the old `differ`. The brief says that a page that agrees sets it to 0; a wide table could have ended `refused` early. Fixed in the same file. Test: `cut values`, "a page kept for a cut value sets the count of groups that differed back".

Both tests fail with the source as it was committed and pass now.

## Known limit, not fixed

A list of more than 100 values that is changed between two of its calls, and still has rows on its next page, can hold values of both states without a count. The vendor puts no time on such a list, so nothing shows it. The next read of changes gives the row again. Written into docs/DECISIONS.md beside the limit of the same minute that the builder named.

## Files changed

- `packages/server/src/intake/sources/notion.ts`
- `packages/server/test/intake/sources/notion.test.ts` (two tests added, none changed)
- `docs/DECISIONS.md` (one line at the end)
- `autobuild/reports/TIMPVNS07.md` (names the two code files as changed after the full run, as the brief asks)

No protected path, no file gate.mjs lists as shared and no frozen contract file was changed, by the step or by this review.

## What was checked

- Read whole: the diff, notion.ts, notion-window.ts, notion-ids.ts, the connector; notion-cells.ts and the parts of notion-lists.ts, run.ts, define.ts, answer.ts and call.ts the source touches. Compared with the brief item by item: cursor, changes, groups, 503, cut values, missing columns, 204, codes.
- A random test of its own, in a temporary file since removed: tables of 1 to 45 rows in one to three groups, short pages, small query limits, 503s, 504s on values, a last group that gives fewer rows, and rows trashed, made and edited before any call, those for values too. Looked for: a row lost, twice or of two states, a wrong list of links, and a `values_cut` count that is not the number of cut cells. Before the fix, about 8,000 tables gave 10 wrong cells; the 7 cases looked at in a repeat (the rest of that run was not waited for) were all problem 1. After the fix, 14,000 tables with more frequent edits gave none, and every read came to its end. Its edits gave at most 60 links, so the known limit above was not exercised.
- Tests: none weakened. The changed expectations in notion-cells.test.ts and notion-lists.test.ts follow from the brief (`shown`, `unique_id`, odd results of a search).
- Security: `cleanSecrets` with its test through the real gate; no request with an id, key or cursor that is not ours; no value in a notice.
- No copied file, so nothing for THIRD_PARTY.md.

## Commands

All nine checks of this step in `autobuild/plan.json` were run after the last code change, each exit 0: the track's eight test files, the figures of the kit, the type check of the test, typecheck with lint, check, and the proof of the full run.

`pnpm verify` was not run again in full. The brief asks for that only when a shared file changes; the builder's run (exit 0 in 3367 s) was before these two fixes.
