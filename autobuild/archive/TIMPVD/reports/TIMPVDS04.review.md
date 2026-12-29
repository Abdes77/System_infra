# TIMPVDS04: review

Five problems found and fixed, all in the track's own files under `intake/sources`, and four rules that no test held now have one. No frozen
contract file and no path the builder was barred from was changed.

## Found

All five need an answer that is cut or broken; an ordinary account does not produce them. By the brief's scale 1 to 4 are high (rows or values missing
without a word), so `Open at high: 0` was not true when the step was handed over. It is with these repairs.

1. **High, fixed. A read that ends with its first answer said nothing where the vendor gives no `items_count`.** F1 closed this for a number that is too
   large and left `null` as a plain `done`, while a read of two pages says `rows_not_compared`. Now both say it (`monday-long.ts`, `stepAfter`).
   Test: H14 `a first page that ends without a count to hold it against says so`.
2. **High if the vendor counts top rows only (not known), fixed. Lower rows stood for missing top rows.** On a multi-level board of 40 top rows, one answer
   with 10 of them and 50 rows below was a plain `done`, since F1 compared all 60 with 40. With more rows than the number, the top rows alone are compared now.
   Test: H14 `lower rows do not stand for top ones that a single answer leaves out`.
3. **High, fixed. F3 held inside one parent only.** The id `X` under one parent and `X` with U+0000 under another became one subitem, the other gone, where
   one or both came as ids without a row. The ids of the whole answer are compared now (`monday-subitems.ts`, `handedOn`). Test: H9 `two ids that read as one are not one subitem`, three more forms.
4. **High, fixed. An empty 204 or 304 in place of the list of boards or users was "none", without a word.** F4 looked at rows only. It is `bad_answer` now, as it already
   was for the account and the fields. Test: H14 `an empty body in place of a list of boards or users is not "none"`.
5. **Medium, fixed. Two values of one row for one column: the first was gone without a word.** `bad_answer` now (`monday-cells.ts`).
   Test: beyond the list `two values for one cell are bad_answer: one of them would be gone`.

**Two older expectations changed, both to something stricter:** `monday-long.test.ts` (`cannot be compared where the vendor gives no number`) wanted no notice after a
single answer, and `monday.test.ts` (`refuse more boards than asked for ...`) wanted an empty list for an empty body. They asserted 1 and 4. The step's own H14 test also
listed `null` among the counts that give no notice; it moved to the new test. The reasons are in docs/DECISIONS.md (three lines `TIMPVDS04 (review)`); 4 departs from
the letter of V2 for lists, not for rows. NOTICES.md: one half sentence at `rows_not_compared`.

**Missing tests, added** (the code was right, a planted fault stayed green): the 48 planned minutes (a board of 62 pages); pages of ids counted in the hour of their
cursor; a later group whose first page names no cost; `error_code` beside a list of errors nobody knows.

## Run

- Before any change: the eight `monday*` test files, 713 of 713.
- After the last change, every check of the step in `autobuild/plan.json`, each exit 0: `sources` and `connectors` 2,110 of 2,110 in 39 files, none skipped
  (`monday-harden` 140), the `tsc` line, the figures of the kit at target, the report's lines, the catalogs, files outside the track, typecheck with lint, `check`.
- **No new full `pnpm verify`.** The brief asks for one only after a change to a file of the gate note's first line, and none was changed (same hashes). So the
  recorded full run (97,576 tests, 63 of them skipped, none failed) is of the code before these repairs; the two folders and the three phases are what covers them.

## Planted

25 faults, one at a time, each file restored and the whole difference compared by its hash afterwards.

- 20 red at once. Repairs 1, 2, 3 and 5 taken back; an item by id nobody asked for; the limit of rows applied to parents; the wait for parents in place of ids; the whole
  budget for one page; an unreadable column of subitems unsaid; the last id of the page before anywhere in it; a missing cursor as the end; a limit named twice; the same
  cursor again; rows of another board; an unknown status as active; an unsafe id of a person; a group without a title; an unknown label unsaid; a value under
  another type; the calls beside a group not counted.
- 4 stayed green and are red with the tests named above.
- 1 stayed green because it changed nothing: for repair 4 a second line refused the empty body too. That line was superfluous and is gone. The proof for 4 is the older
  test, which asserted the empty list against the old code and failed against the new.

## Tried with a throwaway test, deleted

- 40 random accounts (four budgets, six prices of a row, HTTP 200 and 429, boards in groups and subitems with cut lists): no request after a first page was refused, and every read
  that began ended with every id. 17 never began, since their first page cost more than the budget: that is F8 of the step's report, and all ended with a code.
- 150 answers with one to three rows taken out, half with another row put in their place: none that ended was without a notice.
- Problems 2, 3 and 4 were shown there before they were repaired.

## Read

The brief, the diff, the four source files, the connector and `monday-harden.test.ts` whole; parts of the hardening list, the kit, the fake, the runner and
`procedures/connections.ts` (F9 is as the report says). The operations are called by the source alone; the open way through a workflow step is named under `Known limits:`.

## Left as they are

- F8, F9 and F10 lie in protected files of other tracks; none loses a row.
- A classic board that gives more rows in one answer than its number says nothing; a read of several pages says `rows_not_compared`. No loss follows from it.
- At about one page a minute, a board with as many groups as pages is read as one and refused with `board_too_long`, though by groups it could end.
- Two groups whose ids differ only by U+0000 share one option, so a row can show the title of the other: a wrong text, no loss.
- If the vendor gives no `items_count` for ordinary small boards, repair 1 puts a notice on each of them. The live check shows it, with the other two unknowns of the step's report.
