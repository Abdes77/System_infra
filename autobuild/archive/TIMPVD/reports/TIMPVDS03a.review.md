# Review of TIMPVDS03a · The source `monday`, pure part: fields, options and cells

Four faults found and repaired in `packages/server/src/intake/sources/monday-cells.ts`, each with a test in `packages/server/test/intake/sources/monday-cells.test.ts` that is red without the repair. No frozen contract file and no protected path is changed, by the step or by me. No request went to `api.monday.com`.

## Found and changed

1. **Medium: a telephone number could become another one.** Monday's page calls `phone` digits, and they may hold the country's code already. A German `4915112345678` (a mobile, +49 151 12345678) is also a valid local number without its 0, so the cell became `+494915112345678`, without a notice. Where both readings are valid for the country and differ, the number now stays as written. A line `TIMPVDS03a (review)` is in docs/DECISIONS.md.
2. **Medium: a column with the id `item` lost its second field.** Whether a field is ours was told by the key's start `item.`, so the second field of a link, email, timeline or week column with that id (`item.text`, `item.until`) was read as one of ours: always empty, and `cell_unreadable` in every row. Our keys are now a closed set.
3. **Low: a page without a list of columns kept sums as typed values.** `rowReader` took a missing `board.columns`, or one of over 20,000, as "nothing is calculated". It is now `bad_answer`. The connector always gives the list, so this only guards the callers of 03b to 03d.
4. **Low: one cell counted under two codes.** A dropdown or people cell emptied because of a later bad member still gave `option_unknown` ("cells with the row's own label") or `teams_left_out` beside `cell_unreadable`. It now gives `cell_unreadable` only.

**Missing test added.** The brief asks that every code given has the members the table names; only the codes were compared. One test now gives all 13 codes of this file and compares `object`, `column` and `count`.

## What I ran

- Every check of the step in autobuild/plan.json, after my last change, each exit 0: the three test files (290 of 290 passed: 67 + 122 + 101, none skipped or todo), the `tsc` line for the test file, the catalog and file-list checks, and the phases `typecheck`, `lint` and `check`.
- No full `pnpm verify`, as the brief says: the run of TIMPVDS04 covers this step. No server was started.

## What I planted

One at a time in `monday-cells.ts`, against monday-cells.test.ts, each restored. The first 12 ran against 66 tests, the last two against 67.

| Fault | Failed |
| --- | --- |
| status label by the settings' `index` instead of its `id` (named in the brief) | 7 |
| date taken from the caller's zone instead of the UTC pair | 4 |
| `is_leaf` looked at in columns without a rollup | 3 |
| teams and agents kept as persons | 3 |
| `option_unknown` not given | 3 |
| the function `NONE` taken as a rollup | 2 |
| a link to several boards keeps a target | 2 |
| `settings_unreadable` not given | 2 |
| the text of a number not checked | 2 |
| the links that were not looked at left out of `ids_cut` | 1 |
| the characters of a page not summed | 1 |
| an id no double holds only empties the cell | 1 |
| repair 1 taken out | 1 |
| repair 1 without the comparison of the country's code | 1 |

The last one first passed all tests; I put a United States number that reads as a Belgian one into the test, and then it failed.

## What I fed it

A throwaway test, deleted: 14 telephone numbers (with and without code, short, with letters, two in one, 5,000 characters, wrong or no country); status ids 0, -1 and as text; the older settings with `labels_positions_v2`; 24:00 and a leap second; half an hour value; negative ratings; empty and equal labels of links and emails. Beside the first fault, nothing was wrong.

## What I read

The brief, the vendor note section 5, both sections of VENDOR_FACTS.md, rows 7, 8, 11 and 20 to 27 of the hardening list, `cells.ts`, `define.ts`, the judging part of `run.ts`, the answers of the connector, the brief of 03b, and the whole step. The fake's added `Email_text` and the asked `label` are the same in the connector and the fake. Nothing was copied, so no row in THIRD_PARTY.md is owed.

## For later steps

- **03b must compare the type of each saved column with the page, as its brief says.** `rowReader` reads by the type of the value: a link column that became a text column would give its text in both fields.
- An id of a link or person is not checked for a `|`; one with it would read as two. The vendor's ids are numbers.
- A saved column that a row does not give is an empty cell without a notice; 03b's check for columns that are gone covers it.
