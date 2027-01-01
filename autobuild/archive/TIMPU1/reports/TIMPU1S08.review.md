# Review of TIMPU1S08 · PDF: tables

Four faults in the product code and one weak check in the tests were found and repaired. Each repair of the code has a case in `packages/intake-docs/test/pdf-tables.test.ts`.

## Repaired

1. **High: a row was lost without a notice.** The last row of an open table can wait for the next page (`held`). When another block with two texts in a line came under the table on the same page, the state of the table was overwritten, and the row was in neither `lines` nor `tables`. A plain running foot in two parts (`Hadley Tools ... Confidential`) was enough. Found with 60,000 random documents: 6 lost a row. After the repair 0 in 60,000 of the same kind and 0 in 240,000 with feet in columns and beginnings of other tables. (`table-pages.ts`)
2. **Medium: the same foot ended the table.** It was taken for the header of a new table, so the rows of the next page were `table_uncertain`. Now such rows wait with the open table (`under`): when they stand at the same place on the next page they are feet and the table goes on; else they can begin another table, as before. Rows that waited and stand again at the same place are never a header. `resume.ts` checks the new member. (`table-pages.ts`, `resume.ts`)
3. **Medium: a state over 16 kB.** A table of about 165 columns or more that reached the end of its page gave a state of 19 kB (200 columns) to 48 kB (500), also after its header was left out. By `protocol.ts` a state over 16,000 bytes is refused; I measured the size, and did not run such a file through the reading process. Now two of its columns go on, marked as not certain.
4. **Medium: two records in one row.** Two tables side by side with the same names (`Part | Price | Part | Price`) became one table with `Part_2` and `Price_2`. A header that is the same two or more names over again is now uncertain.
5. **Low: a check that proved nothing.** For the `text` documents a found row passed when each of its cells was printed anywhere in the document. Now they must be printed on one line. No table is found in `text`, so nothing tests it yet, as the builder's report says.

Existing test changed: the case of 500 columns repeated ten names, which fault 4 now makes uncertain. Its columns have a name each now; its assertions are the same.

Four lines were added to `docs/DECISIONS.md`. No frozen contract file and no expected document was changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Not repaired

- **`pdf-tables.test.ts` takes more than the 5 s of the brief here:** 5.0 to 6.6 s alone, 6.6 s with the package. It was already 5.7 s alone before this review. About 3.6 s is the reading of the two border documents. The gate checks only the 100 s of the package.
- A foot of three lines in columns (address, bank, telephone) looks like an uncertain table. A table over it ends on its page, its last row can become a line, and the later pages are lines with `table_uncertain`. No cell is wrong and nothing is lost, but such invoices are common: worth a look in TIMPU1S10.
- Two different tables side by side with rows on the same lines and other names (`Part | Price | Service | Cost`) come out as one. The rules of 10.1 cannot tell them from one table.
- The wrong table the builder's report names (a first row of words on a later page taken for a header) is still possible.
- A page of 10,000 lines of the worst shape can become `page_unread`, as the builder's report says. I did not measure it again.

## Checked

- The brief, design 10.1, the whole diff, and `collect.ts` and `parent.ts` where the parts of a table are joined. The builder's claim that these two needed no change holds.
- One call against calls of 1 and 2 pages over 380,000 random documents in all: equal lines, tables and notices, and every state was accepted after JSON. Apart from the lost rows of point 1, every word came out once.
- Gate commands after the last change: `guard`, `tests` (46.7 s of 100 s, 847 passed), `report`, and `verify.mjs --only typecheck`, `lint` and `check`: each exit 0. The test prints `0 wrong cells in 9 found tables; 9 of 9 clean tables whole` and `96 tables found, 12558 cells, 0 wrong`.
- The full `pnpm verify` was not run: this review changed only `packages/intake-docs` and `docs/`, for which the gate note does not ask it.
