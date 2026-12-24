# TIMPVDS03b · The source `monday`: boards, users, and the whole read of a board

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**No full `pnpm verify` in this step:** the run of TIMPVDS04 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the comparison of the row's board id left out) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours: the step's tests and the three phases.

## Outcome

Every active board of an account can be listed, described and read whole; a read that cannot be whole ends with a code, and one that lost something says so. Subitems follow in 03c.

## Read

- packages/server/src/connectors/types/monday.ts; packages/server/src/intake/sources/monday-cells.ts, define.ts; run.ts lines 600 to 655 and `readSlice`
- pipedrive.ts (the pattern: head, `failureOf`, `columnsOf`, `readByCursor`); pipedrive.test.ts lines 1 to 80; the exports of fakes/monday.ts
- autobuild/SPEC.md Q40.287 to Q40.290; docs/design/part-40-sources-review.md section 1 (V1 to V11); autobuild/VENDOR_FACTS.md "Boards", "Items and paging", "Limits", "Added at planning"
- autobuild/HARDENING_LIST.md rows 3 to 6, 12 to 19, 28 and 29: suspicions; rows 3, 4, 5, 12, 13, 14, 28 and 29 are closed here

## Owns

- packages/server/src/intake/sources/monday.ts (new) and one line in intake/sources/index.ts; packages/server/test/intake/sources/monday.test.ts (new) and one line in `KEYS` of registry.test.ts there
- repairs of monday-cells.ts, the connector, the fake and their tests, named in the report; labels as in 03a; `- TIMPVDS03b:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the kit and its cases; the shared lists of TIMPVDS02.

## Interfaces

`defineIntakeSource({ key: 'monday', feature: 'intake.monday', connectors: ['monday'], kind: 'sheet', params: [], pace: { pageSize: 500, maxCalls: 1, timeoutMs: 10_000, ... }, account, objects, fields, read, users })`. No `pipelines`, no `files`. The code spells no vendor word for a record type (check `no-crm-code`).

**What the source judges**, since only it knows the question: another board's id on the board **or on a row** is `bad_answer`; more rows than asked for is `bad_answer`; `{ empty: true }` is "no rows, finished" on the first page and `bad_answer` later (the kit's `empty-body`); `{ field_limit: true }` is `too_large`, and `rate_limited` when one parent was asked.

**Objects.** Key: the board's id, its pattern checked before any call. `count` = `items_count`. A **classic** board whose subtasks column names another board also gives the object `<parent>.<child>` (its reading is 03c; label `<board> / <column title>`, `count` null). A multi-level board, whose column names itself, gives none, and a board listed as `sub_items_board` is no object: no row comes twice. `document`,
`custom_object` and other types: a counted notice. 100 boards a page; the list ends at an empty page. `too_large` gives an empty page whose cursor holds a smaller limit (50, 25, 5, 1) and the page worked out anew. For each object whose read takes over 100 calls a notice `calls_needed` with the number, from the parent's `items_count` by the rule below and the one call for its fields: so the preview shows it beforehand.

**Lists by page number** (boards, users): the cursor holds the page, the limit and the last id handed on. The next question asks page n and, as `before`, page n-1: if its last id is another one, rows have moved and the answer is `cursor_expired`.

**Reading.** The source's cursor is its own small JSON, checked by a schema: object, vendor's cursor, time of its first request (`ctx.now`), group, the count of the first page, rows handed on, the largest limit. It holds no text of the customer.

- another object: `cursor_expired` **before any request**; 60 minutes since the first request likewise, but for long boards (below). The vendor's refusal of an old cursor is `cursor_expired`; any other 400 stays `refused`
- **size**: the first request of a board asks for `min(100, size)` rows, every later one for `size` (docs/DECISIONS.md, TIMPVDS01a). So a board of n rows takes 1 call up to 100, else 1 + ceil((n - 100) / 500). From the cost of the first page and the account's budget a minute the cursor keeps the largest limit that stays under eight tenths of it
- all levels are asked for when the saved fields have `parent_item`; an answer whose `hierarchy_type` says otherwise is `cursor_expired`. No page is thrown away for it
- each page compares the board with the question: gone, or not `active`, is `not_found`; a saved column that is gone, archived or of another type is `cursor_expired`; a new column changes nothing
- **rows that move**: the first and the last page both say `items_count`. Fewer rows handed on than the smaller of the two: the notice `rows_moved` with the difference, never a plain `done`. Rows of a group begun anew count once: the cursor keeps the count of the finished groups and that of the present one. An id twice on a page is one row, the later one. A cursor equal to the one just used is `bad_answer`. `waitMs` is handed on with the rows

**Long boards.** A cursor dies after 60 minutes, and the same board begun anew dies again. So when the first answer shows that more than 100 calls are left:

- a classic board with fewer groups than such calls is read **group by group**, each with its own cursor and time (that first page is given without rows; one call). The next group is the smallest id, as text, after the present one among the `groups` each page names, so no list is kept and none is skipped when one goes. When a group's cursor has died, that group alone begins anew; its rows are handed on again under
  the same ids, which the caller saves over (design section 8, "A page read twice is an upsert there")
- a long board that cannot be read by groups (levels, or more groups than calls) counts as one group: it begins anew once by the same rule
- **refused:** a group whose cursor died twice, and, already after the first answer, a board that counts as one group and needs over 1,500 calls: an empty page with the notice `board_too_long` and the calls, then `too_large` **with no further request**, never `cursor_expired`, after which the caller would start at row 1 three times. 1,500 calls in 60 minutes is 2.4 s a call, our judgement: a line in docs/DECISIONS.md

**What changed: `full`** (Q40.289). Every row has `changedAt` from `updated_at`; `since` changes no request; no early stop at an older row.

**Known limits**, in the head of the file: each read of changes costs a whole read; deleted, archived items and archived boards are not named or counted; whether `updated_at` moves with a link, a comment or a subitem; the runner never raises a halved size, so one dense stretch makes the rest dearer; the spent day; the pinned version and `2027-04`.

## Done when

- describe `gone`: a board removed, archived or hidden between two pages, and every forged key of row 3, give the code and no row, never `done`; `refusals`: each code of the connector, day against minute, and row 29 (both answers give `signed_out` through `askSource(open, 'account')`)
- describe `cursors`: every exchanged pair of boards is `cursor_expired` with no request; the same after 61 minutes; a swapped `board.id` in the rows of page 2 is `bad_answer` (row 4); two boards, 1,001 and 3,000 rows in one answer (row 28)
- describe `lists that move`: boards and users with one removed, added at the front and reordered after page 1 (row 5); `columns that change`: row 13; `rows that move`: row 14, the row or the notice
- describe `long boards`: a fake board of over 100 calls (small pages set by the test) with a wait of 61 minutes in the third group: all rows, fewer than twice the calls of one read; the two refusals make no further request
- describe `objects`: boards of all kinds of row 12 with their notices, `calls_needed`, and 3,000 boards by count of requests; `reading`: the requests of the large board are 100, 500, 500, 500, 500
- describe `changes`: with `since` the requests are those of a whole read; an `updated_at` nobody can read is null; describes `account` and `users` pass
- both registry lists have one added line; the three phases pass

## Out of scope

Subitems, the levels' own tests and the kit's cases (03c); a call from TIMPVW; the runner; screens.
