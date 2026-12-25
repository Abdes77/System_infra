# Review of TIMPVNS08 · Harden

No fault was found in the code of the step. Four tests proved less than they said or left out a case the brief names; they are repaired in `packages/server/test/intake/sources/notion-harden.test.ts`. No source file was changed. No high finding is open.

## Problems found, all in the tests

1. **Low. H4 took any of four ends for good.** `null`, `refused`, `cursor_expired` or `not_found` passed for every change of columns, so a read that always ended early would have passed. Each change now has its one expected end: `refused` when the vendor refuses a deleted column or the related table is no longer shared, else whole.
2. **Low. H8 allowed too many notices.** The upper limit was the number of rows, which nothing could pass. Now a notice beyond the cells that lack something is allowed only for a list of exactly 25, which cannot be told from a cut one.
3. **Low. H7 left out 401, 429 and 500 on the second group of a wide table**, which the brief names ("on the second group of a wide table the same"). Added; nothing of the page is handed on.
4. **Low. A test of H11 said "under two seconds of the one thread, not seven" in its name and measured no time.** The name now says what is checked: at most 100,000 texts.

Added as an attack of the review, in H9: the token with a JSON escape as the next place of a **cut list**. The repair of finding 4 covers rows and lists of tables, not this third place. It holds: the connector refuses the cleaned cursor before a request, the cut is counted, and the token is in no page, state, log or record.

## What was attacked and holds

- **The limit of 100,000 texts**: 60 rows of which three in ten are heavy, over windows and capped queries, with 12 seeds, and a wide table of which only the second group is heavy. Each row came once; the size went down to 3 and stayed.
- **The time of the limit**: 100,000 searches for one token took 1.5 s here, in line with the comment in the connector (18 microseconds each).
- **Names of the prototype** (`__proto__`, `constructor`) as column names: each value in its own column.
- **Time zones**: 10,000 different or unknown names take under a second, and the store of formatters in `@erp/formula` is bounded.
- **Labels of options** are looked up in a list made once, so many choices are no quadratic work.
- By reading: the members a search hands on are all the source reads of it; the one form of a row's id agrees with the marks that compare groups and with links; the check of the next cursor after the cleaning; the count of characters before a page fills the memory; the messages and codes of refusals.
- The tests the report cites by name exist.

## To know, not changed

- An ordinary full page of 100 rows and 100 choice columns (0.8 MB) is over the limit of texts, so such a table is read in pages of 50. That costs calls, not rows.
- A **single row** over the limit ends the read of its table with `too_large`. The report names this only for descriptions. It takes a row like 100 rollups of 25 entries with 8 options each. The cause is `cleanJson` in `packages/server/src/connectors/call.ts` (finding 7 of the report); once that searches all texts at once, the limit can go up.

## Checks

All commands of the step in `autobuild/plan.json` were run after the last change, each exit 0:

- `notion-harden.test.ts`: every describe H1 to H14 passed, none skipped, 133 tests.
- Both test folders: 39 files, 2,277 tests passed.
- KIMP20 to KIMP22: missing, repeated, badRequests, badBuilds and found 0.
- Types of the test file, the lines of the report, the files outside the track, typecheck with lint, and check.
- The full `pnpm verify` was not run, as the brief says.

No frozen contract file was changed, no protected path was touched, and no file was copied from elsewhere.
