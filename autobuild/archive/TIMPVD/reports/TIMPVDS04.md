STATUS: DONE

# TIMPVDS04 · Harden: the connector and the source read as an attacker would

No request to `api.monday.com` (its schema file included), no account, no key. Everything below is proven against the made-up vendor `fakes/monday.ts` only; what the real one does is not known. New test file: `packages/server/test/intake/sources/monday-harden.test.ts` (132 tests).

Verify: exit 0 in 3523 s

Before that run: 25 December 2026, 09:05:52 UTC; `up 1:39, load average: 3.02, 3.10, 2.19` (the three phases had just ended); `free -m` 16,087 total, 865 used, 15,221 available, no swap; 117 tenants in erp_test, after the pruning. It ran once, on `taskset -c 0-2`, by the lines of the gate note.

## Done when

1. **The report** has `## Looked at` with H1 to H30, `## Findings`, `Known limits:` and the line on what is open at high.
2. **The describes and the two folders.** `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors` (the gate's own line): exit 0, 39 files, 2,102 tests passed, none failed, skipped or todo; `monday-harden` 132 of them.
3. **The figures**, `.tmp/intake-sources/monday.json`: rows 1737, missing 0, repeated 0, pages 16, stops 16, requests 949, badRequests 0, badBuilds 0, planted 1, found 0.
4. **The gate's other checks**, each exit 0: `node tools/db/ensure.mjs`; the `tsc` line; the catalogs (only `connectors.monday` and `connectors.importNotices`); no file outside the track.
5. **The three phases**: `typecheck` with `lint`, and `check`: exit 0, before the full run and after it.
6. **The full run**: `verify: ok in 3522.7 s`; 2,374 files and 97,513 tests passed, 34 files and 63 tests skipped, none failed. The eight monday files in it: 713 tests, all passed. The files changed by this step have the same hashes before and after it.

## Looked at

Short names: `harden`, `connector`, `source`, `cells`, `subitems`, `long` are `monday-harden`, `monday-connector`, `monday`, `monday-cells`, `monday-subitems`, `monday-long` `.test.ts` in `packages/server/test/intake/sources`. "Probe" is a throwaway test of this step, deleted after its run.

| Row | What was tried | What happened | The test, by file and name |
|---|---|---|---|
| H1 | Probe: 200,000 inputs over all operations with query text, lists in lists, `__proto__`, `query`/`variables` as inputs, full-width digits, half surrogates | 6,532 built, each a text of the closed set with its variables; the rest `ConnectorInputError` | connector: `documents` "20,000 inputs: a text of the set with the variables it declares, or nothing"; `refuses` |
| H2 | Probe: 13 forms of errors beside good rows (empty object, null, empty text, list in a list, `error`, `status_code`, a code as a list) on a board and on subitems | never `done`, nothing thrown | connector: `errors`, all; harden: `H30 …` |
| H3 | Probe: 18 odd object keys (points, full-width digits, leading zero, blank, 19 and 20 digits, ids of boards the list leaves out) | a code each time, no row; badly formed keys without a request | source: `gone`; connector: `no board` |
| H4 | Saved cursors changed by hand, of another board, list, vendor and kind of object | a code, or rows of its own object only | source: `cursors`; harden: `beyond the list` "a saved cursor changed by hand gives a code, or rows of its own object only", "cursors of another vendor, of a list and of another kind of object ask for nothing" |
| H5 | Probe: 250 random histories of removals and additions between the pages of both lists | 66 read whole, 184 `cursor_expired`; no board or user that stayed was missing | source: `lists that move` |
| H6 | Death by our clock and by the vendor in a board, a group and a page of parents, once and twice; an answer for another group; 61 to 100 pages at one a minute | **F5**, repaired. Once: every row comes. Twice: `too_large` and `board_too_long`. Another group: `bad_answer` | harden: `H6 a cursor that dies` |
| H7 | A column that is there without a value; a value under another type than its column | **F2**, repaired | cells: `links`; harden: `H21 …` "a column the page has and a row gives no value for is counted, not quietly empty", `beyond the list` "a value under another type than its column, or a group of no id, is counted" |
| H8 | A group cell without an id or with one nobody knows | empty without a word: part of **F2**, repaired. Status labels held | cells: `options`, `cells`; harden: the last test of row H7 |
| H9 | Null lists on every page and at one parent; lists cut to 0, 1 and 7; `ids: null` everywhere; five changes of the child board; two ids that read as one | the last is **F3**, repaired; the rest held: every subitem once, or a code, or counted | harden: `H9 subitems`; subitems: `cut lists` |
| H10 | Closed: a read is always `full` | the same requests with a time as without | source: `changes` "asks the same with a time as without one, and stops at no older row" |
| H11 | Probe: 21 forms of a date: no seconds, 24:00, a leap second, a zone in the hour, 29 February, full-width digits, lists, `__proto__` | the right day or moment, or empty and counted; never the zone of the caller | cells: `dates`; harden: `H26 …` |
| H12 | Probe: a board of the list with an unknown or null type or hierarchy, without a name, count, columns or id | listed, or counted in `boards_left_out`, or the list is `bad_answer`; never dropped without a word | source: `objects`; harden: `H18 …` |
| H13 | Read the tests for a gap: a column removed, archived or of another type, before and between pages; one nobody saved | `cursor_expired` where a saved column is concerned, otherwise the read goes on | source: `columns that change`; subitems: `child columns` |
| H14 | Moves in a board, between groups and of parents, with a loss and a gain that cancel out; a short first page; an empty body | **F1**, **F3**, **F4**, repaired; the moves are handed on or counted | harden: `H14 rows that move`; long: `rows that move` |
| H15 | Probe: the six limits inside a 200, in three forms each | the day `quota_spent`, the others `rate_limited`; `too_large` for the limit of a field, and for a spent budget the header shows as full. With 429 the runner sees the status only: F8 | source: `refusals`; connector: `limits`, `errors` |
| H16 | Small budgets, HTTP 200 and 429, on boards, groups, parents and pages of ids | **F6**, repaired: no page after the first is refused | harden: `H16 a query that costs too much`; source: `sizes` |
| H17 | Cursors of 3,000 characters, with signs, quotes and line ends, too long, or of control characters | back as they came, in a variable; what is too long stops the read with a code | harden: `H17 odd and long cursors` |
| H18 | 3,000 boards | one request for each hundred; two refused ones where over 25 boards exceed 4 MiB | harden: `H18 3,000 boards` |
| H19 | A smaller page after page 2, for boards and subitems; a vendor whose cursor counts in pages of the limit | every row once; with such a vendor rows are lost and `rows_moved` says so (its number: `Known limits:`) | harden: `H19 a smaller page in the middle of a list` |
| H20 | Columns with the ids and titles of ours; an id with a point | each cell from its own place; an id that could be a key of ours refuses the board | harden: `H20 columns named like ours` |
| H21 | `__proto__`, `constructor`, `toString` as columns, options and groups | names like any other | harden: `H21 names of the prototype` |
| H22 | Too many rows, values, columns, labels and groups; looks at members counted | refused before one is looked at; looks grow with the answer alone | harden: `H22 answers of 4 MiB` |
| H23 | 12,000 links in one cell | the cell ends after a whole id, the rest is counted | harden: `H23 12,000 links in one cell`; cells: `sizes` |
| H24 | Teams, agents, people who left, a user without a status | only persons give a user id; the last is **F7**, repaired | harden: `H24 teams, agents and people who left`; cells: `people` |
| H25 | `1e400`, `1,5`, `NaN`, `0x10`, large values, ids over 2^53 | empty and counted, exact, or `bad_answer` | harden: `H25 numbers and large ids`; cells: `numbers` |
| H26 | 3 MB, broken JSON and deep nesting as a date, settings or the answer | that cell is empty and counted; the answer itself `bad_answer` | harden: `H26 JSON inside a text` |
| H27 | Formulas, mirrors, every type of the fake | not asked for, and named in a notice | harden: `H27 formulas and mirrors` |
| H28 | 1,001 and 3,000 items in one board, two boards, two groups, two child boards, more items by id than asked | `bad_answer`, no row | harden: `H28 more rows or boards than were asked for` |
| H29 | The test of a connection with a token refused inside a 200 | the list says `signed_out`; the button's code judges the status alone: **F9**, not of this track | connector: `current_user` "a token the vendor refuses in a good answer is signed_out" |
| H30 | Six codes in the two forms of errors, with the token and a customer's name in every text; `readError` with statuses | only our codes leave the connector | harden: `H30 the vendor’s error texts`; connector: `secrets` |

`beyond the list` also holds: waiting ids of another board; two tenants with one board id and overlapping reads; a whole run of the kit (one address, the closed set, the version, one call a question); a feature switched off in the middle of a read; every regular expression on 100,000 characters under 50 ms, as the shortest of five runs; 10,000 answers with one member removed or replaced.

## Findings

| | Severity | What was wrong | Repair | Test (harden) |
|---|---|---|---|---|
| F1 | High | A read whose first answer ended it was a plain `done`, even with 3 rows of a board that counts 500 | `monday-long.ts` `stepAfter`: what is short of `items_count` is `rows_moved` | H14 "a first page that ends short of the vendor’s own count is no plain end" |
| F2 | High | A column the vendor gives no value for, a value under another type, and a group without an id were empty cells without a word | `monday-cells.ts`: counted as `cell_unreadable` | H21 "a column the page has …"; beyond the list "a value under another type …", "10,000 good answers …" |
| F3 | High | Two ids of one answer that differ only in U+0000 became one row; the other was gone. Only a vendor that misbehaves can do this | `monday.ts`, `monday-subitems.ts`: `bad_answer` | H14 and H9 "two ids that read as one …" |
| F4 | High | An empty 204 or 304 in place of the first page read as an empty board without a word | `monday.ts` `unsaid`: `rows_not_compared`, 1. It stays `done`, as the kit's `empty-body` demands | H14 "an empty body in place of the first page …" |
| F5 | Medium | A board of 61 to 100 pages at one page a minute began anew until the runner gave up, with a code | `monday-long.ts` `limitsAt`: read by groups from 48 pages for each page a minute pays | H6 "a board of 70 pages …", "and in one group …", "the subitems of 7,000 parents …" |
| F6 | Low | Subitems asked for by id knew neither budget nor wait and met refusals; rows came all the same | `monday-subitems.ts` `nextIds`, `waitByCap`; `import_items` hands on the budget | H16 "pages of subitems asked for by id …", "few parents and then many ids …" |
| F7 | Low | A user without a status was taken for one who left | `monday.ts` `users`: `bad_answer` | H24 "a user without a status …" |

Against the code as it was before this step, 13 of the 131 tests the file then had go red, at least one for each of F1 to F7. A test of H16 and a part of one of H9 came later; a planted fault showed each red.

Not of this track, nothing changed:
- **F8, Medium**, `packages/server/src/intake/sources/run.ts:217`: a query that costs more than the budget, refused with HTTP 429, is `rate_limited`, so a first page that can never fit is waited for and not made smaller, except where the header shows the budget is full. No row is lost: the read does not end as whole. For TIMPVH.
- **F9, Medium**, `packages/server/src/procedures/connections.ts:132`: the button that tests a connection takes `test.ok(status)` before the result, and monday.com refuses a token with HTTP 200. By reading, not by a run: it would show "OK" for a refused token. The read itself says `signed_out`.
- **F10, Low**, `packages/server/test/intake/sources/kit.ts:504`: `flood` repeats the outer list, here the boards, so `too-many-rows` never sees too many items of one board. H28 does.

Open at high: 0

Known limits:
- Closed by sister tracks, not here: a token in JSON `\u` escapes (TIMPVG, `call.ts`); an `import_*` operation called from a workflow step (TIMPVH); the code of a refusal with HTTP 429 (TIMPVH, F8).
- Unknown until the live check: whether `items_count` counts archived items (then `rows_moved` would be a false alarm on many boards, now also on small ones); whether the vendor leaves out empty values (then `cell_unreadable` would count them). Both err towards saying too much.
- A cursor that stands for a row, and just that row is moved (03c). A move that leaves `updated_at`. A row restored or moved in with old times can hide one loss.
- If the vendor's cursor counts in pages of its limit, a smaller size loses rows; `rows_moved` says so, with a number too small by the rows that came again.
- One refusal with 429 can follow the death of a cursor, since the new first page is asked without a wait for its price.
- A cursor of about 16,000 control characters stops the read with a code.

## Planted faults

Thirteen, one at a time, each restored and compared after. Eleven went red at once: ids not capped, no wait after ids, parents long by calls only, 100 planned minutes, the page before not compared, the group not compared, a cell cut by the runner, agents as persons, a long date value looked at, cursors held to 2,048 characters, no version header. Two did not (the wait after parents without the ids, a merged list of ids): a test was added for each, and both are red now. A first round of plants showed no red at all because my script read only one of the two output streams; it was thrown away and run again.

The random-answer test also had a poor number generator at first and tried few distinct changes. With a sound one, 60,000 changes in a probe found the group and type parts of F2.

Deviations:
- F1 changes a rule of TIMPVDS03c ("a read finished by its first answer gives no notice"); see docs/DECISIONS.md. The sentence of `importNotices.rows_moved` now names that cause, in both catalogs and NOTICES.md.
- One assertion of `monday-connector.test.ts` changed: the output of `import_items` also has `budget`, `left` and `resetMs` (F6). It lists the exact keys as before.
- `autobuild/state.json` was changed before this step began; it is not mine.

Skipped: nothing of this step. No live check belongs to it.

For docs/THREAT_MODEL.md, "Data from a connected platform": the vendor's own count is held against every read, also one of a single answer; a value kept back is counted, never quietly empty; ids that clean to one are refused; F8 and F9 as open points.

Rule 14: nothing generic was written, so nothing was searched; no dependency added, no file copied.
