STATUS: DONE

Verify: exit 0 in 3691 s

This was the **second** full run of this step. The first one was red in a file of this track (below, "The full runs"); the cause was repaired in
the code, no limit was raised, and since the code had changed the run was made again.

## Done when

1. **The tests of `cleanData`, and all of packages/server/test/connectors.** `cleanData` draws a fresh mark up to three times, each time one pass over
   the joined texts, and goes text by text only when all three were cut. Describe `a cut mark`: 14 tests, passed.
   - One and two cut marks and then one that fits: `cleaned` equals the cleaning text by text; 2 and 3 passes over the joined texts, no text searched alone.
   - Three cut marks: 3 passes, then each text alone; the same output.

   | Planted fault | Red of the 14 |
   |---|---|
   | one draw only | 9 |
   | a cut result is taken | 12 |

   Side by side, a throwaway script (deleted): the old `cleanData` (6007dd8d2), the new one and a plain cleaning text by text, on 60,000 generated answers with
   random marks and marks from a small alphabet: 0 differences. The new one drew once 58,910 times, twice 503, three times 587.

   | 1.7 million empty texts, one secret of one private-use character | Time |
   |---|---|
   | mark not cut | 0.3 s |
   | cut once | 1.9 s (the brief expected about 0.6 s) |
   | cut three times | 9.3 s (the brief expected about 35 s) |

   One measurement each, outside `callConnector`. The figure of 35 s is that of the review of TIMPVGS08a; I did not reproduce it.
2. **The tests.** `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`, on the final files: 35 files, 1736 passed, 0 failed.
   Figures of both sources: missing 0, repeated 0, badRequests 0, badBuilds 0, found 0 (requests 821 and 382).
3. **Describes `H1` to `H13`** in google-harden.test.ts, all there, 93 tests passed: H1 21, H2 4, H3 4, H4 10, H5 5, H6 3, H7 4, H8 23, H9 3, H10 3, H11 5, H12 5, H13 3.
4. **The three phases**, run as the gate does: typecheck and lint exit 0, check exit 0. Type check of the three changed test files: exit 0.
5. **The full run**: `Test Files 2195 passed | 34 skipped (2229)`, `Tests 89622 passed | 63 skipped (89685)`, 0 failed. Copied to `.tmp/google-verify-TIMPVGS09.json`.
   In it, passed: google-connectors 55/55, google-sheets-cells 183/183, google-sheets 90/90, google-contacts 73/73, connectors/call 49/49, google-harden 93/93.

## The full runs

| | First | Second |
|---|---|---|
| Result | exit 1 after 3371 s, 1 failed, 89620 passed | exit 0 after 3691 s |
| `uptime` before | 16:56:03, load 2.68, 2.89, 2.04 | 18:02:11, load 2.64, 3.97, 4.21 |
| `free -m` | 15,290 of 16,087 available, no swap | 15,268 of 16,087 available, no swap |
| `df -h /` | 57G free of 252G | 57G free of 252G |
| Databases, tenants in erp_test | 14, 101 | 14, 187 |

Before each: `prune-test-tenants.mjs --all` (191 deleted, then 0) and `vacuum analyze` on erp_test.

The red test of the first run: google-sheets-cells.test.ts, `currency` > `never throws and is quick on long text`, 76 ms against 50. The slowest text there (100,001
quotation marks) takes 4 to 11 ms on a quiet machine and took 7 to 33 ms beside eight busy processes, so the machine's load did most of it. The gate note allows no second run
for a red test *outside* the track; this one is inside, so I repaired the code (finding 9) and ran again. That test is unchanged. Whether the second run would have been green
without the repair I do not know.

## Looked at

Tests are in google-harden.test.ts unless another file is named. `quick` there is the real runner, source and connector `build`/`read` without the gate and database.

| Row | What was tried | The test, or why none is needed |
|---|---|---|
| H1 | port, user name, trailing dot, backslash, `..`, encoded slash, Cyrillic and full-width letters, zero-width space, 100,000 characters; 20,000 links changed at random; lists that are no list, 21 and 100,000 links | `H1`; more shapes in google-sheets-cells.test.ts `links` |
| H2 | 15 names (quotes, `!A1:Z9`, a name that closes the quote and adds a parameter, `{{secret:...}}`, `A1`, 1,000 characters and emoji), line breaks, two alike but for case, a Google that mixes the two up, two tabs with one id | `H2`; finding 3 |
| H3 | every member of a cursor changed to 23 values, `s`, `a`, `o`, `x`, `__proto__` added; another tab, a copy of the spreadsheet, other columns; cursors of the other source | `H3`; finding 4. No customer text in a cursor: also google-sheets.test.ts `hostile cursor` |
| H4 | every member of every answer of both sources, 17 wrong kinds each (missing, null, 1e308, -0, 5,000 levels deep...): over 1,500 answers a source; 204 and 304 in the middle; 1.4 million `{}` as rows, cells, blocks, tabs, people, memberships | `H4`; findings 1, 2, 5, 6, 7 |
| H5 | a sheet changed at each page, 10,000,000 rows, a growing `rowCount`, 429 in `objects` and `fields`, a row deleted above the header during a search | `H5`; finding 1 |
| H6 | 29 patterns in 5 forms of 100,000 characters through every exported function and through the reads; 1,000 rows of 500 columns; 20,000 date cells | `H6`; finding 9. A full page of 20,000 dates with a named zone takes about 0.5 s of the thread |
| H7 | five page sizes with blank rows; an id twice on a page, also after U+0000 is removed; `c0`, 2^53+1, 40 and 41 digits; 6,100 pages with deletions only | `H7`; finding 6 |
| H8 | the brief's list, zones of +14, -12 and Kathmandu, unknown zones such as `__proto__`; 5,000 random numbers round the edges | `H8`; nothing found |
| H9 | the token written into names, cells, page tokens, headers and errors; two answers of each question compared for shared objects | `H9`; **corrected by TIMPVGS10b:** this proved contacts only. For sheets the fault broke the JSON, so every answer was `bad_answer` and nothing was shown; TIMPVGS10a repaired the test. Who can call: google-connectors.test.ts `who can call`, unchanged since TIMPVGS05a |
| H10 | 20,000 random inputs for each connector; addresses in every place of an answer | `H10`; nothing found |
| H11 | cells of 100,000 and 100,001 characters, a page over 3.5 MB through the gate, size 1, a header row that is too large alone, a contact with 500 of everything | `H11`; nothing found |
| H12 | 403 for scope, API off and administrator, everywhere and on `people/me` only; 401 | `H12`; nothing found. All three are `not_allowed`: a screen can say that access was refused, not which of the three it was |
| H13 | each feature off; two connections read in turns; 1,100 unknown zones and 1,100 spellings of a known one | `H13`; finding 8 |

## Findings

Each repair but number 9 was taken out again by itself, and a test turned red each time. Number 9 has a test, but was not taken out.

| No. | Severity | What was wrong | Repair | Test |
|---|---|---|---|---|
| 1 | medium | `fields` searching in small pieces: a row above the header deleted between two pages made the first person the header | the number of rows `r` in the search cursor; fewer rows are `cursor_expired` | H5 "a header that moves up" |
| 2 | medium | an answer of cells with `gridProperties` missing or below the rows asked for ended the read after its first page, as if whole | `bad_answer`, or `cursor_expired` with a cursor | H4 "a number of rows that is missing" |
| 3 | low | two tabs with one id: the rows of the first under the name of the second | `bad_answer` | H2 "two tabs with one id" |
| 4 | low | the cursor of a tab was taken for the same tab of a copy of the spreadsheet | both ids are in the cursor's hash | H3 "of one tab" |
| 5 | low | a spreadsheet answer without any tab gave nothing and said nothing | `bad_answer` | H4 "without a tab" |
| 6 | medium | contacts: an id twice on one page gave two rows of one id; saving such a page in one statement would fail each time (from reasoning: nothing saves pages yet) | the later row stays, notice `row_repeated` | H7 "an id twice" |
| 7 | low | contacts: `deleted: "true"` was read as an empty person who is there; a group name that is a number was left out without a word | `bad_answer` | H4 "a `deleted`", "a name of a group" |
| 8 | low | 1,000 made-up time zones fill a cache of the whole process (`packages/formula/src/values/dates.ts`), and later zones of every tenant are built anew each time | `knownZone` looks a zone up once a page, outside that cache | H13 "time zones" |
| 9 | low | formats and shown forms of any length were searched | over 1,000 characters they are not read | H6 "a pattern or shown form" |

Findings 2, 3, 5, 7 and 8 need a Google that answers wrongly; a person with a Google account alone cannot cause them, as far as I know.

Open at high: 0

Known limits:

- **A moved row (H5, from the review of TIMPVGS07).** A row moved from below the last row handed on to above it, while another above it goes and `rowCount` stays, is missing without a word. No cheap check closes it: Sheets gives no version of a tab, and reading all rows above again would be the whole read at each page.
- The new check of `fields` sees fewer rows only. A row deleted above the header while another is added elsewhere, or cells deleted and shifted up, keeps `rowCount` and is not seen. `read` compares the header's names, so it is `cursor_expired` there unless they still match.
- `objects` and `fields` have no pace; 429 there is `rate_limited` and the same cursor works later (tested).
- A tab that is blank for more than 6,000 pages ends as `bad_answer`.
- A 200 with `{}` in the middle of the contacts is read as the last page, without a mark. Google leaves empty lists out, and whether it always sends a sync token at the end is not confirmed, so I did not refuse it. **Corrected by TIMPVGS10b:** it is `bad_answer` now.
- A volatile formula (`NOW()`) in the header or the last row handed on is `cursor_expired` at each page.
- When a clock hour comes twice, the first one is taken.
- A token that Google sends back split or in JSON escapes is not cleaned (docs/THREAT_MODEL.md, known limits 1 and 2). **Corrected by TIMPVGS10b:** the limit was one line, not the gate: what an operation read was cleaned again, but only of the refresh token and named values. Since TIMPVGS10a it is cleaned of the sent token too, so the escapes are closed; the split token is not.

For the orchestrator, outside this step:

- `packages/formula/src/values/dates.ts`, `formatters`: any caller that hands on a zone text from outside can fill that cache (finding 8 closes it for Google Sheets only).
- No fault was found in the runner or the kit.

## Changed

- `packages/server/src/connectors/call.ts`: `cleanData` only. `packages/server/test/connectors/call.test.ts`: `a cut mark` only.
- `packages/server/src/intake/sources/`: google_sheets.ts, google_contacts.ts, google-sheets-cells.ts. The connector file and both fakes are unchanged.
- `packages/server/test/intake/sources/google-harden.test.ts` (new).
- Ten and one `- TIMPVGS09:` lines in `docs/DECISIONS.md`; `TIMPVG-F2` in `autobuild/FINDINGS.md` stays open for three cut marks in a row (about 1 call in 500 million for one private-use character).

Deviations:

- Two existing tests changed with the code. In `a cut mark`, the test of 5,000 calls asked for exactly 8 numbers drawn a call; a cut mark draws again, so it is now 8, 16 or 24, looked at for each call, and the tests that want text by text plant the cut mark three times. In google-sheets.test.ts one expected search cursor has the new member `r`.
- google-harden.test.ts turns the token refresh off for the two connections of `quick`, which send no token. The tests that go through the gate use the real one.
- No package was searched for: everything here is specific to the two sources.
- `autobuild/state.json` was modified before I started; I did not touch it.

Skipped: none. Nothing was checked against Google itself (TIMPVGS10).
