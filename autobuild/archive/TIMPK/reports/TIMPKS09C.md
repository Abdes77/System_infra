STATUS: DONE

# TIMPKS09C: a fresh set of tables, made before anything is measured on it

Counts:

| Group | Tables | Columns | Columns with a field | person | organisation | sale | none |
|---|---|---|---|---|---|---|---|
| english | 7 | 69 | 37 | 2 | 2 | 2 | 1 |
| swedish | 7 | 78 | 43 | 2 | 2 | 2 | 1 |
| mixed | 7 | 80 | 46 | 2 | 2 | 2 | 1 |
| all | 21 | 227 | 126 | 6 | 6 | 6 | 3 |

The three tables of no type: equipment (`fresh-en-07`), courses (`fresh-sv-07`), vehicles (`fresh-mx-07`).

Lists of people with the full name under a bare `Name` or `Namn` (`field: null`): `fresh-en-02` (with `Company`), `fresh-sv-01`, `fresh-mx-01`.

Ambiguous:

- `fresh-en-04`: organisations under a bare `Name` with e-mail, phone and town. Several firms carry a person's name (`Tom Ashdown Joinery`). The cells show firms and what they supply.
- `fresh-sv-04`: organisations with a contact person's name, title, direct number and e-mail. Each row is a customer, with trade, turnover and size.
- `fresh-mx-02`: people with five columns about their employer (number, web, town, size, name). Each row is an applicant; employers repeat.
- `fresh-mx-04`: a second organisation list under a bare `Namn`, with a contact person, an empty `Fax` and a column without a header.

Not read: none of packages/intake/src, packages/intake/dictionaries, the held-out tables, the other tests of the package, the reports of this track, autobuild/failed, autobuild/PLAN_REVIEW.md, `git stash` or the end of docs/DECISIONS.md was opened. What I did see beyond the "Read" list:

- My cuts of the two older briefs were too wide. Of TIMPKS02.md I also saw the scorer's interface, its limits (kinds 95, right 60, wrong 2, type 80), titles and later sections. Of TIMPKS02B.md I also saw the lines after `mixed`, with the totals per group, field, kind and format.
- From tables/english.ts, swedish.ts and mixed.ts (not held-out) I listed the `kind`/`format` notations, some `note` lines and the kronor cells, to write formats the same way. I did not open english.ts or mixed.ts.
- `pnpm test packages/intake/`, a check of this step, printed `KIMP2a 100 % (606 of 606), held-out 100 %`. That is the figure for column kinds on the earlier tables. It came after the tables were finished, and no table changed afterwards.
- autobuild/plan.json was read only through the command the brief gives (this step's checks).

No detection, matching or proposal was run on a fresh table.

## Done when

1. `pnpm verify` exits 0. Run in the background as the brief says; the log ends with:

```
 Test Files  1373 passed | 26 skipped (1399)
      Tests  51949 passed | 46 skipped (51995)
verify: pnpm test ok in 1549.8 s
verify: ok in 1550.0 s
exit 0
```

Verify: exit 0
Verify time: 1550 s

Verify notes: one run, no failing test. The session was paused and the machine restarted after this run had ended. The run was not repeated: its log is complete, and no tracked or new source file is newer than its start. The skipped tests are in other files; none is in `fresh.test.ts`.

2. `fresh.test.ts` passes with the six titles, nothing skipped; `fixtures.test.ts` passes unchanged.
   `pnpm exec vitest run packages/intake/test/fresh.test.ts packages/intake/test/fixtures.test.ts`: `Test Files 2 passed (2)`, `Tests 34 passed (34)`. The check that counts titles: `6 tests passed, every label counted`.

3. This report has `Counts:`, `Ambiguous:` and `Not read:`.

This step's other checks:

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `pnpm test packages/intake/`: 18 files, 1783 tests passed
- files present, totals with `FIXTURES` 61 and `HELD_OUT` 21, and no use of the measured code: exit 0 each
- the two checks that read this report could not run before it existed

## How the tables were made

Headers, value pools and expectations are written by hand. A seeded script in a scratch folder (not committed) wrote the cells. The same script compared the cells with my own reading of design 14.3 (share of cells that read as the kind, few values, all different, day and month order) and found no disagreement in the final tables. It uses no code of the package.

While making them I changed some cells and headers after looking at the printed tables, for example so that won and lost deals carry 100 and 0 percent and British rows have British postcodes. None of these changes followed a measurement.

Points where the reviewer may differ:

- `fresh-en-03` `vat_no` expects no field, because `registration_no` stands beside it
- `fresh-en-04` `Phone` is `text` with the field `phone`: 2 of 13 cells hold words
- `fresh-en-06` `Job` is the name of the sale
- `fresh-mx-03` `Email_2` and `fresh-mx-06` `TOTAL_2` expect no field

Existing code (rule 14): no search; the step has nothing generic to reuse.

Deviations: none from the brief's result. The reading beyond the "Read" list is under `Not read:`.

Skipped: none.
