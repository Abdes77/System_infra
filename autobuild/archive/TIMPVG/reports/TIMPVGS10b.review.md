# TIMPVGS10b · Review

Four behavioural faults and two untrue sentences found; all repaired, each behavioural repair with a test. No frozen contract file and no path of point 5 was changed.

## Found and changed

1. **High: the fall-back from long stretches went back and forth, and did not cover a late answer (S6, `google_sheets.ts`).** Found with the tests the chain session asked for.
   - Where only 1,000 rows at once work, every second page failed: 34 failures in a grid of 40,000 rows, for as long as the blank part lasts.
   - A stretch that came too late was left to the runner. It halves the size of the read, which never grows again: 40,000 rows took 212 pages, now 43. A stretch that always
     got a 503 would have been asked for again until the runner gave up after a day, although a plain page worked.
   - Now a stretch of more than one page that is `too_large` or `unavailable` goes back to one page, and the cursor keeps half of it as the longest one (`m`) until a filled row
     is found. It can fail at most six times in one blank part (64, 32, 16, 8, 4, 2 pages). At a real outage this is one call more before the runner's waits begin.
2. **Medium: the end of the list of labels was refused (S2).** The connector dropped the sync token of `import_groups`, so a last page with only that token looked like `{}` and ended as
   `bad_answer`, against "a last page that is only a sync token stays good". `import_groups` now says `last: true`; the token itself is not handed on.
3. **Medium: `01.234` shown for 1234 was kept as text without a word (S3), and `0.123` for 123.** As text they read as 1.234 and 0.123. The number is given now, with `zeros_cut` for the first.
   A phone number with one dot, and `01.234` for 1.234, stay as shown. The fault is older than the step, but S3 decides exactly this for `01,234`.
4. **Low: two sentences were not always true.** `currency_not_read` blamed the sheet also when the currency is clear and the field is not `money`. `columns_added` said "New columns" also for those
   cut by `too_many_columns` (run with 520 columns). Both changed in en, ar-XB made by its script, and the rows of NOTICES.md.

One expected value was changed: google-contacts-connector.test.ts, an answer of labels with only a sync token, is `{ rows: [], last: true }`, before `{ rows: [] }` (point 2).
Three `(review)` lines are in docs/DECISIONS.md.

## The fall-back, as asked by the chain session (H15 in google-harden.test.ts)

Every answer to more than N rows fails. The rows are the same as in a plain reading in every case, none lost and none twice, and the size of the read stays 1,000. Calls include the two of the fields.

| | N | Rows of the grid | Pages | Calls | Failed |
|---|---|---|---|---|---|
| no gate; too large, and 503: the same figures | 64,000 | 2,000,000 | 45 | 92 | 0 |
| | 8,000 | 2,000,000 | 264 | 530 | 2 |
| | 1,000 | 2,000,000 | 2,003 | 4,008 | 2 |
| real gate; over 4 MiB, and late: the same figures | 64,000 | 300,000 | 19 | 40 | 0 |
| | 8,000 | 100,000 | 27 | 56 | 2 |
| | 1,000 | 40,000 | 43 | 88 | 2 |

- **Bound, checked by the test:** pages at most `rows / L + 45`, L being the longest stretch that works (two blank parts, each with up to 14 growing pages and 6 failures; 5 for the rest). Calls are twice the pages and 2.
- Filled rows close behind a blank part: 4 failures (64,000, 32,000, 4,000 and 2,000 rows).
- **Late** is a real timeout of the gate, set to 50 ms for the answers that never come; every other call keeps its 6 s. The waits between tries are on the test's clock.
- **Even one row fails:** the read is `stopped`, `done` false, the cursor kept, and only the rows handed on before are counted.
  - Too large ends with `too_large`: the runner halves the size at once from 1,000 to 1; 13 failures, 60 calls.
  - Too late ends with `unavailable`: the runner waits 30 s up to an hour between tries, halves the size at every second timeout, and stops a day after the first refusal in a row.
    52 failures and 138 calls in the run measured; the number moves a little with the spread of the waits, so the test asks for under 70 and under 200.

## Checked

- **Each repair taken out by itself is red.** 21 faults over the google-harden, google-sheets* and google-contacts* tests: 1 to 9 red each (S1 1 and 3; S2 1, labels 1; S3 2 to 9; S6 1 to 8; texts 1 each).
  They ran before repair 1. Five more on repair 1, over google-harden: no cap 10, late left to the runner 5, no fall-back 12, cap kept after rows 8, cap lost after a blank page 9.
- **Random sheets of my own** (throwaway test, deleted; also run before repair 1): 120 sheets of 1 to 120 columns, all or a third of the columns saved, blank stretches of up to 6,000 rows, answers too large and
  random 503s, at the sizes 1,000, 61 and 7: 57,912 pages, no row lost, none twice. The step's own random sheets (H14) and H15 pass after repair 1.
- `header_not_sure`: silent for plain tables, holes, one-cell titles and one column. It speaks for a filled column without a name, which follows from the brief's rule.
- Read: the brief, the diff, both sources, the connector, the runner, the independent reading, NOTICES.md, FINDINGS and the corrected reports.

## Runs, after the last change

- sources, connectors, i18n and config: 103 files, 3,825 passed. `tsc` over the six google test files: 0. typecheck 0, lint 0, check 0. No full `pnpm verify`, as the gate note says.
- KIMP20 to KIMP22, both sources: missing 0, repeated 0, badRequests 0, badBuilds 0, found 0; requests 821 and 382, as before.

## Left as it is

- Still not known, since no real Google was asked: how fast it answers a stretch of 64,000 blank rows and whether it leaves blank rows out (TIMPVG-F5).
- A tab with more than about 6,000,000 blank rows in a row where only 1,000 rows at once work still ends as `bad_answer`, by the runner's limit of 6,000 pages without rows. It is said, and was so before the step.
- `0,123` shown for 123 gives 123 without a notice: the value is right and only a filling zero is gone.
