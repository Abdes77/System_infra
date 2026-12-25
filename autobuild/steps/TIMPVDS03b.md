# TIMPVDS03b · The source `monday`: boards, users, and a board read by its cursor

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

Every active board of an account can be listed, described and read to its end by one cursor; a read that cannot go on ends with a code. Boards too long for one cursor and rows that move under the read follow in 03c, subitems in 03d. Nothing can start a read before TIMPVW, so the steps in between are never in use.

## Read

- packages/server/src/connectors/types/monday.ts; packages/server/src/intake/sources/monday-cells.ts, define.ts; run.ts lines 600 to 655 and `readSlice`
- pipedrive.ts (the pattern: head, `failureOf`, `columnsOf`, `readByCursor`); pipedrive.test.ts lines 1 to 80; the exports of fakes/monday.ts
- autobuild/SPEC.md Q40.287 to Q40.290; docs/design/part-40-sources-review.md section 1 (V1 to V11); autobuild/VENDOR_FACTS.md "Boards", "Items and paging", "Limits", "Added at planning"
- autobuild/HARDENING_LIST.md rows 3 to 5, 12, 13, 15 to 19, 28 and 29: suspicions; rows 3, 4, 5, 12, 13, 28 and 29 are closed here

## Owns

- packages/server/src/intake/sources/monday.ts (new) and one line in intake/sources/index.ts; packages/server/test/intake/sources/monday.test.ts (new) and one line in `KEYS` of registry.test.ts there
- repairs of monday-cells.ts, the connector, the fake and their tests, named in the report; labels as in 03a; `- TIMPVDS03b:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the kit and its cases; the shared lists of TIMPVDS02.

## Interfaces

`defineIntakeSource({ key: 'monday', feature: 'intake.monday', connectors: ['monday'], operations: [the seven `import_*` of the connector, never `current_user`], kind: 'sheet', params: [], pace: { pageSize: 500, maxCalls: 1, timeoutMs: 10_000, ... }, account, objects, fields, read, users })`. No `pipelines`, no `files`. The code spells no vendor word for a record type (check `no-crm-code`).

**What the source judges**, since only it knows the question: another board's id on the board **or on a row** is `bad_answer`; more rows than asked for is `bad_answer`; `{ empty: true }` is "no rows, finished" on the first page and `bad_answer` later (the kit's `empty-body`); `{ field_limit: true }` is `too_large`, and `rate_limited` when one parent was asked.

**Objects.** Key: the board's id, its pattern checked before any call. `count` = `items_count`. A **classic** board whose subtasks column names another board also gives the object `<parent>.<child>` (its reading is 03d; label `<board> / <column title>`, `count` null). A multi-level board, whose column names itself, gives none, and a board listed as `sub_items_board` is no object: no row comes twice. 100 boards a page; the list ends at an empty page. `too_large` gives an empty page whose cursor holds a smaller limit (50, 25, 5, 1) and the page worked out anew. For each object whose read takes over 100 calls a notice `calls_needed` with the number, by the rule below and the one call for its fields (for a subitem object 100 of the parent's `items_count` a call): so the preview shows it beforehand. `document`, `custom_object` and other types are `boards_left_out`.

**Lists by page number** (boards, users): the cursor holds the page, the limit and the last id handed on. The next question asks page n and, as `before`, page n-1: if its last id is another one, rows have moved and the answer is `cursor_expired`.

**Reading.** The source's cursor is its own small JSON, checked by a schema that refuses an unknown member: object, vendor's cursor, time of its first request (`ctx.now`), `cap`. TIMPVDS03c and 03d add members, so its reading and writing is one exported pair of functions. It holds no text of the customer.

- another object: `cursor_expired` **before any request**; 60 minutes since the first request likewise (03c changes that for long boards). The vendor's refusal of an old cursor is `cursor_expired`; any other 400 stays `refused`
- **size**: the first request of a board asks for `max(1, ceil(size / 5))` rows (100 at 500; docs/DECISIONS.md, TIMPVDS01a), every later one for `max(1, floor(cap * size / 500))`. `cap` is 500, or the largest limit whose cost, by the first page, stays under eight tenths of the smaller of the account's budget a minute and 5,000,000 (the vendor's limit of one query); where no header gives the budget it is taken as 1,000,000, the smallest the page names. So no refused request goes out again as it was, but at one row: the runner halves 500 to 250 to 125, and a fixed 100 would go out three times.
  **The wait:** `cap` alone is not enough, since the page after a small one costs more than what is left of the minute, and the connector's `waitMs` looks only at the page just read. `import_page` and `import_children` also give, beside `cost` and `budget`, `left` (points left of the minute) and `resetMs` (milliseconds until it turns, at most 60,000); each is missing when the headers do not say it. When the next request, at the cost of a row of this page (`cost` by the rows asked for) times its own limit, costs more than `left`, the page carries the larger of `waitMs` and `resetMs`; without `resetMs` a minute; without `left` or `cost`, `waitMs` as it is. One exported function, for 03c and 03d too
  A board of n rows takes 1 call up to 100, else 1 + ceil((n - 100) / cap); `callsFor`, exported, is the one place of this rule
- all levels are asked for when the saved fields have `parent_item`; an answer whose `hierarchy_type` says otherwise is `cursor_expired`. No page is thrown away for it
- each page compares the board with the question: gone, or not `active`, is `not_found`; a saved column that is gone, archived or of another type is `cursor_expired`; a new column changes nothing
- an id twice on a page is one row, the later one. a cursor equal to the one just used is `bad_answer`; `waitMs` is handed on with the rows

**What changed: `full`** (Q40.289). Every row has `changedAt` from `updated_at`; `since` changes no request; no early stop at an older row.

**Known limits**, in the head of the file: each read of changes costs a whole read; deleted, archived items and archived boards are not named or counted; whether `updated_at` moves with a link, a comment or a subitem; the runner never raises a halved size, so one dense stretch makes the rest dearer; the spent day; a first page that costs more than the budget and is refused with HTTP 429, which the runner sees as a status only and waits for (a finding for the chain session), or inside a 200 with `r=0`, which the connector reads as `rate_limited`; the pinned version and `2027-04`.
- An answer without a member the source asked for (`before` for the lists, `parent` for the fields of a child) is `bad_answer`: the connector cannot see it was asked for (review of TIMPVDS02). One test.

## Done when

- describe `gone`: a board removed, archived or hidden between two pages, and every forged key of row 3, give the code and no row, never `done`; `refusals`: each code of the connector inside a 200, day against minute (no test expects what the runner makes of a coded HTTP 429 today: TIMPVH changes it), and row 29 (both answers give `signed_out` through `askSource(open, 'account')`)
- describe `cursors`: every exchanged pair of boards is `cursor_expired` with no request; the same after 61 minutes; a swapped `board.id` in the rows of page 2 is `bad_answer` (row 4); two boards, 1,001 and 3,000 rows in one answer (row 28)
- describe `lists that move`: boards and users with one removed, added at the front and reordered after page 1 (row 5); `columns that change`: row 13
- describe `sizes`: after `too_large` on page 1 and on page 3 no request goes out twice but at one row; a costly row and a small budget give a `cap` under which no later page is refused, also when the fake refuses with HTTP 429; 4,000 points a row and a budget of 1,000,000: no 429 in the whole read, and the first page carries the wait; no header: the smallest budget; a cost of 0 or none: 500
- describe `objects`: boards of all kinds of row 12 with their notices, `calls_needed`, and 3,000 boards by count of requests; `reading`: the requests of the large board are 100, 500, 500, 500, 500
- describe `changes`: with `since` the requests are those of a whole read; an `updated_at` nobody can read is null; describes `account` and `users` pass
- both registry lists have one added line; the three phases pass

## Out of scope

Long boards and rows that move (03c); subitems, the levels' own tests and the kit's cases (03d); a call from TIMPVW; the runner; screens.
