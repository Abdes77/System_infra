STATUS: DONE

# TIMPVGS10b · What a wrong looking sheet does is said; built-in texts from the catalog

No full `pnpm verify`, as the gate note says: the run of TIMPVGS10 covers this step.

## Done when

1. **Each repair has a test that is red without it.** Each fault was put into the real file by itself, then the google-harden, google-sheets\* and
   google-contacts test files were run and the file was put back.

   | Repair | Fault | Red |
   |---|---|---|
   | S1 | `fields` does not say it | 1: H14 "a title of two cells" |
   | S1 | the first page of `read` does not say it | 3, the kit's `notices` among them |
   | S2 | only an empty 204 or 304 is refused, as before | 1: "takes an answer with nothing in it after a page token as bad" |
   | S3 | percent, date, date and time, time, zeros: each without its notice | 3, 4, 7, 5, 7 |
   | S3 | `-007`, `007.50`, `00000` not kept | 6 |
   | S6 | no longer stretch | 6; the test then counts 2,001 pages and 4,004 calls |
   | S6 | all rows found are handed on | 2 |
   | S6 | goes on after the stretch, or one row late, or one row early | 3 each, the random sheets among them |
   | S6 | `too_large` left to the runner | 1: "goes back to the plain size" |
   | S6 | the connector takes 1,000 rows only | 8 |
   | Texts | a code without a sentence; a label in the code; other words in `importNote` | 1 each |

2. **The figures of KIMP20 to KIMP22 stay at 0** (`.tmp/intake-sources`): both sources missing 0, repeated 0, badRequests 0, badBuilds 0, found 0;
   requests 821 (sheets) and 382 (contacts), the same as in TIMPVGS09.
3. **The tests.** `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors packages/i18n packages/config`:
   103 files, 3,805 passed, 0 failed. Type check of the six changed test files (`.tmp/google-ts-TIMPVGS10b.json`): exit 0.
4. **NOTICES.md** has every code: compared by a script with the 28 keys of `connectors.importNotices`, none missing. 74 lines.
5. **The three phases**, run as the gate does: typecheck 0, lint 0, check 0.

## S1, S2, S3, S5, S6

- **S1, built.** `header_not_sure` counts the rows below the header with more filled cells, in up to 220 rows for `fields` and up to 20 for the first
  page of `read` (fewer at a smaller size). Same header, same calls (2 and 2). It also speaks for a table with a filled column that has no name: by the
  brief's rule, and the made-up `Kunder` tab is such a table.
- **S2, built**, for people and for labels. A last page with only a sync token, only a next page or only a deletion is taken as before.
- **S3, built.** `time_as_number`, `date_as_number` (also for `DATE_TIME`), `percent_as_fraction`, `zeros_cut`. Percent gives one notice for each column
  and page with the number of cells, not for 0 %. `-007` and `007.50` keep the shown form; `01,234` gives 1234 and a notice, because kept as text it can
  be read as 1234 or as 1.234.
- **S5, built.** The two labels come from the server's catalog; 28 notice texts, the two object names and `importNote` stand in both locales. The test
  takes every word of the form of a code out of the three source files, so a new code without a text fails, and so does a new word it does not know.
- **S6, built.** After a page without a filled row the next asks for twice as many, up to 64 pages (64,000 rows of a narrow tab). 50 filled rows in one
  column of 2,000,000:

  | | Pages | Calls, with the 2 of the fields |
  |---|---|---|
  | before | 2,001 | 4,004 |
  | after | 39 | 80 |

  40 random sheets with blank stretches of up to 4,000 rows, half with answers that become too large, at the sizes 1,000, 333, 50 and 9, against a plain
  reading of the same rows: no row lost, none twice, and the counts of `cells_without_column` agree.

## Existing tests that changed, and why

- google-sheets-cells.test.ts and H8: the expected values have the new notices, and `-012` for -12 is replaced by `-007` for -7, which is now kept.
- google-harden.test.ts, "10,000,000 rows without content": it expected `bad_answer` after 6,000 pages without rows. Such a tab is now read to its end in
  under 170 pages, which it asks for; at a size of 1 the end by the runner's limit is still tested.
- google-sheets-connector.test.ts: the edge of a range is 64,000 and 64,001 rows, before 1,000 and 1,001.
- fakes/google-sheets.ts: two expected notices more, counted by hand (1 `header_not_sure`, 2,593 `percent_as_fraction`).

Deviations:

- `MAX_BLOCK_ROWS` in `packages/server/src/connectors/types/google.ts`, not among the paths of the brief, is 64,000 instead of 1,000, with its test. The
  case the brief names is already read 1,000 rows at a time, so S6 could save nothing within the old limit. The limits of 4 MiB and 6 s for a call stay.
- The brief says S2 replaces a known limit in the head of google_contacts.ts and in DECISIONS. It stood in neither, only in the report of TIMPVGS09. The
  head now has the rule, DECISIONS a new line, and the report is corrected.
- Two sentences more than asked are corrected in TIMPVGS09.md: the known limits about `{}` and about JSON escapes, which no longer hold.
- Rule 14: no package was searched for; nothing here is generic.

Not known, since no real Google was asked: whether it leaves blank rows out of an answer, and how long it takes for a blank stretch of 64,000 rows. If they
are not left out, a stretch is `too_large` and goes back to the plain size; if it takes over 6 s twice in a row, the runner halves the size and with it the
stretch. Neither loses a row. TIMPVG-F5 and TIMPVG-F6 in FINDINGS.md hold what to look at with the first real account.

Skipped: none. The live test is TIMPVGS10's.
