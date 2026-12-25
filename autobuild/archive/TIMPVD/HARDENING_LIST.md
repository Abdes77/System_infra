# Hardening list for monday.com (track TIMPVD)

**Everything here is a suspicion until a test proves it.** The list was written from reading only, before the
connector and the source existed; no test, server or live answer was used. A test that passes at once closes
its row. Facts about the vendor come from `autobuild/VENDOR_FACTS.md`, read on the vendor's pages, which wins over
`docs/design/part-40-vendors/monday-com.md`. "Unconfirmed" marks a row that stands or falls with a fact no page
settles. Corrected on 24 December 2026 to the requests the plan makes. What is said about the kit, the runner and the gate was read in their code.

For the builders (S02, S03a to S03d) and the adversarial tester (S04). High: rows or values are wrong or missing without
a word, or something is written at the vendor. Medium: a read cannot end, the customer's other tools or our
worker suffer, or fewer values are wrong. Low: the rest. Inside a class the costliest comes first.

Short names:

- **Connector**: `packages/server/src/connectors/types/monday.ts`
- **Source**: `packages/server/src/intake/sources/monday.ts`, `monday-cells.ts`, `monday-long.ts`, `monday-subitems.ts`
- **Fake**: `packages/server/test/intake/sources/fakes/monday.ts`
- **Tests** are meant for a new `packages/server/test/intake/sources/monday-harden.test.ts` unless another file
  is named. **Kit** is `kit.ts` with `cases.ts` and `cases-extra.ts` in the same folder.

**The requests these rows assume.** `next_items_page` is not used. Every page is `items_page(limit:, cursor:)` under
`boards(ids: [$board])`, or under one group of it for a long board, and asks beside it `me { id }`, the board's id, state,
count, groups and columns, and `board { id }` of each item: one guard for rows 3, 4 and 13, for no further call
of the daily limit. Subitems are nested in their parents, with `subitems_ids` and the child board's columns; ids
the vendor left out are asked for with `items(ids:)`. Changes are read by `full`: no filter is ever sent.
The connector judges the answer alone; what needs the question (board, limit, first page or not) the source judges.

## High

### 1. A value is written into the document instead of into `variables`

- **Input:** a board id, cursor, column id or date such as `1]) { id } } mutation { delete_board(board_id: 1) { id } } #`,
  also with `"`, `\`, a line break, `"""`, `${`; an input of the wrong type (a list or object where a text belongs).
- **Wrong:** the text becomes part of the query. A personal token can write, so a read could delete a board.
- **Expected:** the body is exactly `{ query, variables }`; `query` equals one of the constants in the file,
  character for character; no constant holds `mutation` or `subscription`; the value stands in `variables` or
  the operation refuses it with `ConnectorInputError`. Size, day and column ids are variables too.
- **Concerns:** Connector; and `posts[].allows` of the Fake. The kit trusts `allows` alone for a POST, so one
  that only looks for the word `query` makes `only-reading` and `only-reading-operations` worthless.
- **Test:** 20,000 generated inputs for all `import_*` (as "A4" in `harden.test.ts`, which knows only GET): each
  build is refused, or its parsed body has two members, a document from the closed set and declared variables
  only. A second test hands `allows` a changed document, a third member and a mutation: all three are refused.

### 2. Errors beside partial data in a 200 answer

- **Input:** status 200 with `data.boards[0].items_page.items` (some values null) **and** `errors: [...]`; the same with
  `cursor: null`; the older form `{ "error_code": "...", "error_message": "..." }` without `errors` or `data`.
- **Wrong:** the rows are taken, the failed columns are empty cells, and a null cursor ends the read as whole.
- **Expected:** an answer with `errors` is never a complete page. The known codes give their `SourceErrorCode`
  (sign-in, right, not found, minute limit, day limit, expired cursor, too costly), an unknown one `bad_answer`.
  No exception for an error in one column's value: the page is refused. That one such cell can stop a board is a
  known limit in the head of the connector.
- **Concerns:** Connector (reading the answer). The kit sends errors only as HTTP statuses.
- **Test:** a table of code, place (`errors[].extensions.code`, `error_code`), with and without `data`, on page 1 and
  on page 2, against the expected code and 0 rows handed on.

### 3. A board that is gone, hidden or never was there reads as empty and complete

- **Input:** `boards: []`, `boards: null`, `boards: [null]`, `items_page: null`, `items: null`, `groups: null`, `me: null` or a missing
  `cursor`, each on page 1 and on page 2; the board is deleted, archived or closed to the person between two pages.
  Also a forged key: a well-formed id of a board the token cannot see, of a `document` board, `0`, `007`, `12e3`.
- **Wrong:** `done` with no rows or only the first pages; nobody hears that a table is missing.
- **Expected:** `not_found` (or `not_allowed` when the vendor says so); a member that is absent or null where a list
  or cursor must stand is `bad_answer`; only `cursor: null` inside a present page is the end. An empty 204 or 304
  after the first page is `bad_answer` too (GraphQL never sends one; the kit tries it from the first page on).
- **Concerns:** Connector, Source. `hostile-object` tries paths and hosts, never a well-formed id.
- **Test:** every null and absence above on both pages through `s.drive`; a world change `removeBoard` after page 1;
  the list of forged keys for `fields` and `read`, each with the code and without a row.

### 4. A cursor of one board read under the name of another

- **Input:** the saved cursor of board A in a question for board B; a cursor of the parent's object in the subitem object;
  a cursor of one group with another.
- **Wrong:** a cursor stands for a place in one board; whether the vendor compares it with the board or group it is sent
  under, no page says. If not, it gives rows of A. They are stored as rows of B, with
  empty cells where the column ids differ and wrong ones where they agree (`status`, `date4` and the like repeat).
- **Expected:** `cursor_expired` before any request: the source's own cursor holds the object and the group. An
  answer whose items belong to another `board.id` is `bad_answer`.
- **Concerns:** Source.
- **Test:** every pair of two boards and their subitem objects with exchanged cursors: `cursor_expired`, `s.requests` unchanged;
  and a fault that swaps `board.id` in the items of page 2: `bad_answer`.

### 5. The list of boards moves between two pages, and a whole board is missing

- **Input:** 1,200 boards read with `boards(limit, page)`; between two pages a board of page 1 is deleted, or (when
  the list is ordered by last use) someone opens a board. The vendor offers two orders only, by creation and by use, both newest first.
- **Wrong:** every later board moves up one place; one board is never listed, without a word. The same for `users`.
- **Expected:** `cursor_expired`, or every board that was there all the time is listed. The order is constant and never
  by use. Page numbers cannot start one row early (V9), but one document can ask page n and, under a second
  name, the ids of page n-1: its last id must be the one in the cursor.
- **Concerns:** Source, Connector, Fake. **The kit does not see this:** `row-deleted` finds paging by the query names of
  the address, and here `page` stands in a POST body; and `offsetLists` cannot name `objects` at all.
- **Test:** `tryAll('objects')` and `tryAll('users')` with a deletion, an addition at the front and a changed order after page 1.
  Name `users` in `offsetLists`, and let the Fake note every `page` variable, so that no other list goes by page unseen.

### 6. The cursor dies after 60 minutes, so a large board is never read to its end

- **Input:** a board of 100,000 rows. At 500 a page that is 200 calls; at 50 a page (row 16) it is 2,000, more
  than a Standard account has for a day. Or any wait of over an hour in the middle: the runner's own steps after
  a 429, or a wait until midnight UTC.
- **Wrong:** `cursor_expired`, the object is read anew from its first row, the same happens again, and after three times
  the run pauses for good (Q40.338). Each start spends the customer's calls again.
- **Expected:** a board of over 100 calls is read group by group (`groups(ids:) { items_page }`), each with a cursor of its
  own; when one dies, only its group begins anew. Long is judged on every page, from the calls made and those left, since
  `items_count` may be too low and a size once halved stays. What cannot end this way is refused with the notice `board_too_long` and
  no further call, and `objects` gives the calls beforehand (`calls_needed`). The cursor holds the time of its first
  request, so one older than 60 minutes costs no call. The same for pages of parents: 100,000 parents are 1,000 calls.
- **Concerns:** Source; the caller TIMPVW. Unconfirmed: the code of an expired cursor; the time held in our own does not need it.
- **Test:** the kit's clock moved 61 minutes after page 2 of a large board, with a Fake that ages its cursors by that
  clock: the drive ends with all rows and fewer than twice the calls of one read; a group that dies twice is refused;
  a board found long only on a later page has no third start.
  `expired-cursor` of the kit proves only the code.

### 7. Links look empty because the plain text of a linked column is null

- **Input:** `board_relation`, `dependency`, `subtasks` and `mirror` values with `text: null, value: null` and the links in
  `linked_item_ids`; the ids as a list and as a single id; a column that points to two boards; a linked item the person cannot see
  (in `linked_item_ids`, absent from `linked_items`); a column type nobody knows.
- **Wrong:** every link is an empty cell and no code says so. Or `display_value` is split at commas and names stand for ids.
- **Expected:** all linked ids in one documented form; a column with two target boards has no `refersTo` and a notice; a mirror or unknown type is left out or
  kept as text, each with a counted notice; a type that should have typed fields but has none is a notice, never quietly empty.
- **Concerns:** Connector (one inline fragment for each type), Source. The kit compares cells only with what the Fake says, so the
  Fake must send the nulls; otherwise `complete` passes on a source that reads `text`.
- **Test:** one row for each shape above, and a test of the Fake itself: `text` and `value` are null for the four types.

### 8. A status shows the wrong label

- **Input:** labels whose `id` and `index` differ (`{ id: 7, index: 1 }`); the older settings form, a map from index to label;
  a label renamed, added or removed between `fields` and page 2; two labels with one text; index 5, the grey one without a
  label; a switched-off dropdown label still set in a row; a group renamed or removed meanwhile.
- **Wrong:** `id` and `index` are mixed and a row says "Lost" for "Won"; one read holds the old and the new name of one label; a
  label added later is the bare number `7` (`choiceCell` gives an id without an option as it is).
- **Expected:** one key for options and cells: the label's `id` in the settings, which is the `index` of the value (the settings'
  `index` is only the order); the saved options give the label on every page; an option unknown to them gives the
  vendor's own label of that row, with a notice; no label is an empty cell. `|` in a label is `/` in options and cells.
- **Concerns:** Source (options and cells), Connector (asking `index` and `label`).
- **Test:** labels in shuffled order with different `id` and `index`; a rename and an addition after page 1; both settings forms.

### 9. Subitems: only the first page, two copies, or under the wrong parent

- **Input:** a parent with 501 subitems; a child board of 1,200 rows; an object key that joins a parent board with a child board
  of another parent; a subitem whose `parent_item` is null (archived parent); a multi-level board, where children stand on the
  same board, up to five levels.
- **Wrong:** a nested `subitems { ... }` has no cursor and may be cut without a word; the child board is listed twice, as "subitems of X"
  and as a board of its own, so each row is imported twice; levels are missing, or children come as parents.
- **Expected:** children are read nested in pages of their parents, since `items_page` of a child board may be refused
  (`InvalidArgumentException`); the nested list is compared with `subitems_ids`, and what is missing is asked for with
  `items(ids:)` on the next page, never passed over; one that now stands on another board is counted, not an error; `subitems: null` with `FIELD_LIMIT_EXCEEDED` is read again with fewer parents;
  a `sub_items_board` is one object only; its columns are compared on each page; the child board comes from the parent's `subtasks` column, and a key it does not name is `not_found`; a row without a
  parent is kept and counted; every level comes once. `items_page` of a multi-level board gives the top level only unless
  it is asked with `hierarchy_scope_config: "allItems"`, and cells with rollup only with `capabilities: [CALCULATED]`.
- **Concerns:** Connector, Source, Fake. Unconfirmed: whether the nested list is ever cut; the columns of a child board by `boards(ids:)`.
- **Test:** complete reads of a classic and a multi-level board with those sizes; the union of ids over all objects has no id twice;
  the crossed key is refused.

### 10. The filter by whole days loses changes at the edge of a day

**Closed: not applicable.** No page confirms the filter, so no filter is sent and changes are read by `full` (Q40.289).
What stays to be shown: with `since` the requests are those of a whole read, no read stops early at an older row
(the vendor sorts inside each group only), and an `updated_at` that is null or unreadable gives `changedAt: null`, never a lost row.

### 11. A date with a time is hours, or a day, wrong

- **Input:** a `date` value with `date`, `time` and `text` in the caller's zone and the UTC pair inside `value`, for a person in
  Auckland and one in Honolulu; a date without a time; a column that holds both kinds; `value` null while `text` is not.
- **Wrong:** local time written with `Z`; or a date without a time moved to the day before.
- **Expected:** a time comes from the UTC pair, as ISO with `Z`; a plain date stays `YYYY-MM-DD` unchanged; when the UTC pair cannot
  be read, the cell is empty or plain text and counted, never a guess.
- **Concerns:** Source. Confirmed since: `value` is in UTC, `text` and `time` in the zone of the caller.
- **Test:** the same moment in three zones gives one cell; a plain date gives the same day in all three.

### 12. Boards that are never listed

- **Input:** an account with classic, multi-level, private, shareable and archived boards, one in the main workspace (`workspace: null`),
  boards of type `document` and `custom_object`; an answer of 25 boards because `limit` was forgotten; a page with fewer boards than asked.
- **Wrong:** multi-level boards are absent from the plain list; or a short page is taken for the last one. A whole table is
  missing and the preview shows nothing.
- **Expected:** every active board with rows is an object; what is left out by type or state is a counted notice; the list ends
  at an empty page, or at a short one only if the vendor's rule is confirmed.
- **Concerns:** Connector (the filter for the kind of hierarchy), Source, Fake (it must hide such boards unless asked).
  The filter is `hierarchy_types`; send both kinds always. Unconfirmed: the largest page. Archived boards are a known limit and not counted.
- **Test:** the objects equal the Fake's boards of all those kinds, and the notices give the rest.

### 13. A column goes or changes its type while the board is read

- **Input:** after page 1 a column is deleted, archived, or replaced by one with the same id and another type.
- **Wrong:** half of the rows have the value and half are empty, with no code: `column_values` may leave out empty columns, so a
  gone column looks like an empty one. Or a value of the new type is read by the rule of the old one.
- **Expected:** the board's columns are compared on each page. A saved column that is gone or has another type is `cursor_expired`,
  so that fields and rows are read anew. A column that is only new changes nothing.
- **Concerns:** Source. The kit's `same-columns` only adds a field.
- **Test:** the three changes after page 1, on a board and on a child board, and an added column as the counter-proof that still ends with `done`.

## Medium

### 14. Rows edited, moved or added while the board is read

- **Input:** an unread row is dragged into a group already read, while another is added to a later one, so that the sums agree; a row is edited while the read is ordered by last update; one item stands
  on two pages, or twice on one page.
- **Wrong:** the moved row is missing and the read is `done`; two rows with one id in one page can make a save in one statement fail.
- **Expected:** never ordered by last update; an id twice on a page is one row, the later one; what a cursor does with moved rows is
  written down. The vendor promises no frozen list, so `items_count` of the first answer is compared with the rows that are neither newer nor
  changed since the read began and were not on the page before; what is short is a notice (`rows_moved`, "at most"). A read that cannot rule a loss out is not a plain `done`.
- **Concerns:** Source. Unconfirmed: whether a cursor freezes the list, any default order, and whether `updated_at` moves with a change of group or place.
- **Test:** a Fake with a live list: a move after page 1 gives the row, or a notice, never plain `done`; one page with a repeated id.

### 15. The limit of a day and the limit of a minute are mixed up

- **Input:** `DAILY_LIMIT_EXCEEDED`, "Minute limit rate exceeded", `COMPLEXITY_BUDGET_EXHAUSTED`, `IP_RATE_LIMIT_EXCEEDED`,
  `maxConcurrencyExceeded` and `FIELD_LIMIT_EXCEEDED`, each once with status 200 and once with 429 (the error page gives 429 to the minute, complexity, concurrency and address limits); rate headers that show 0 calls left in the minute (no header tells of the day).
- **Wrong:** a minute limit read as `quota_spent` stops the read at once; a day limit read as `rate_limited` goes on asking. "Little left"
  gives a wait of 30 s where only midnight UTC helps, or a wait of hours that kills the cursor (row 6).
- **Expected:** in a 200, day is `quota_spent` and the others `rate_limited`, but for `FIELD_LIMIT_EXCEEDED` (row 9) and a budget too small for the query (row 16). `waitMs` tells the two apart, and rows are always handed on
  beside it. With 429 the runner sees only the status; to tell them apart it must read `readError` (design 6.5, TIMPVH). Write that as
  a finding, do not change `run.ts` here.
- **Concerns:** Connector, Source; `run.ts` as a finding.
- **Test:** the twelve answers against code and next wait; headers in odd forms (missing, text, negative, a moment instead of a length).

### 16. A query that costs too much never gets smaller, or restarts for ever

- **Input:** `REQUEST_MAX_COMPLEXITY_EXCEEDED` for 500 rows of a board with 80 columns, with status 200, 400 and 429; a trial account whose
  budget for a minute (1,000,000) is below the cost of one page; any status 400 on page 2 that has nothing to do with the cursor.
- **Wrong:** `refused` ends a read that would work with 100 rows; as `rate_limited` the same query is asked for 24 hours. Copied
  from Pipedrive, a 400 on a used cursor is `cursor_expired`, so the board starts anew three times.
- **Expected:** too costly is `too_large`, so the runner halves the size; so is a spent budget inside a 200 while the headers show it nearly full.
  With 429 nobody reads the answer: the first request asks for a fifth of the size, and its cost bounds the later ones, by the smaller of the budget and
  5,000,000. The same refused request goes out again only at one row. `cursor_expired` only when the vendor says so, or when the cursor is
  older than its life; any other 400 is `refused`.
- **Concerns:** Connector, Source.
- **Test:** a Fake that counts cost by rows and columns: the read ends whole with a smaller size kept; a 400 without a word about the
  cursor on page 2 is not `cursor_expired`.

### 17. A good cursor of the vendor is refused by our own pattern

- **Input:** cursors of 3,000 characters (they may hold the filter), with `%`, `"`, `{`, `\`, a space or letters outside ASCII.
- **Wrong:** a pattern copied from Pipedrive (at most 2,048 characters of a small alphabet) makes page 2 of large or filtered boards
  `bad_answer` for ever.
- **Expected:** in a variable any text is safe, so only the length is bounded, with room for the rest of our own cursor within
  65,536; a longer one is `bad_answer`, never cut.
- **Concerns:** Connector, Source.
- **Test:** those cursors go out and come back unchanged; one over the bound gives `bad_answer`.

### 18. Thousands of boards: the listing alone spends the day or never works

- **Input:** 3,000 boards of 60 columns; an account on Free (200 calls a day); a page of boards over 4 MiB because the query also asks for
  columns and settings.
- **Wrong:** one call for the fields of each board is 3,000 calls before the first row. A page of boards that is `too_large` stays so:
  `askSource` never halves, so no object is ever listed. `askSource` also has no pace, and `Paged` has no `waitMs`.
- **Expected:** `objects` asks only for id, name, type, levels, count and the subtasks column, 100 a page. After `too_large` the source gives an
  empty page whose cursor holds a smaller limit (page numbers worked out anew). The count lets the preview say how many calls it takes.
- **Concerns:** Source, Connector; the missing pace is finding 3 of `autobuild/archive/TIMPV1/reports/TIMPV1.fable-review.md`.
- **Test:** list 3,000 boards and count the requests against a fixed number; the same with an answer over 4 MiB for more than 100
  boards. The kit's `tryAll` stops at 60 pages: a small page size fails there for that reason.

### 19. The page size changes in the middle of a list

- **Input:** pages 1 and 2 are fine; page 3 at 500 rows is `too_large` (long texts) and is asked again with 250 and the same cursor.
- **Wrong:** if the vendor's cursor counts in pages of its first `limit`, rows are left out or come twice.
- **Expected:** all rows once. If the vendor ties the cursor to the size, the source keeps the size in its cursor and says so.
- **Concerns:** Source. Unconfirmed: whether a cursor takes another `limit` than the one that made it. **Every board of over 100 rows depends on it**, since the first page asks for 100 and the next for 500; `rows_moved` would show a loss. The kit's `too-large` lowers the size on the first page only.
- **Test:** `faults.tooLargeOver` switched on after page 2; a live check with 500, then 100.

### 20. A customer's column hides one of ours, or the other way round

- **Input:** columns with the id `name` (monday has one of type `name`), `id`, `group`, `parent_id`, `updated_at`; titles "Group" and "Name".
- **Wrong:** the title of every row is empty, because the `name` column is not in `column_values`; or a field with a key given twice is
  left out as a repeat (the helper `fieldPage` of Pipedrive does that) and the customer's column is gone without a word.
- **Expected:** our own fields have keys no column id can have; `name` comes from the item; both columns exist (`Group`, `Group_2`).
- **Concerns:** Source.
- **Test:** a board with all those ids and titles: the number of fields is right and each cell comes from its own place.

### 21. Column ids that are names of the prototype

- **Input:** column ids `constructor`, `toString`, `__proto__`, `hasOwnProperty`, as columns and in `column_values`; option and group ids of the same kind.
- **Wrong:** a plain object as index gives an inherited function or changes the prototype; a row without the value gets something else, or throws.
- **Expected:** names like any other: a `Map` or `Object.hasOwn`; a row without the column is an empty cell.
- **Concerns:** Source, Connector. The kit does not try it for a vendor; the test of `harden.test.ts` is Pipedrive's own.
- **Test:** as "A8: names of the prototype are names like any other", for column, option and group ids.

### 22. One answer of 4 MiB fills the memory or holds the one thread

- **Input:** 3,000 items; an item with 100,000 `column_values`; 1,000,000 empty `columns`, `labels` or `groups`; 500 rows whose status label has
  50,000 characters; 500 rows of 500 columns.
- **Wrong:** the limits `notTooMany`, `DESCRIBED` and `PAGE_CHARS` are private to `pipedrive.ts`, so a new source starts without them: gigabytes of cells
  from a small answer. Looking for each field in the list of values is 500 x 500 x 500 steps a page.
- **Expected:** lengths are looked at before any member; characters are counted while cells are made, and too many are `too_large`; one
  index for each row. 100,000 rows are read with flat memory.
- **Concerns:** Source, Connector.
- **Test:** the traps of `harden.test.ts` ("refused before one is looked at", "long labels chosen in every row") for items, values, columns,
  labels and boards; a page of 500 x 500 with a counter of looks; a read like `long.slow.test.ts` over 100,000 rows.

### 23. A long list of links is cut inside an id

- **Input:** a row linked to 12,000 items: more than 100,000 characters of ids.
- **Wrong:** the runner cuts a cell at 100,000 characters wherever that falls; `...|1234567890` becomes `...|12345`, the id of another row.
- **Expected:** the source ends the cell after a whole id and gives a notice with the count of links left out.
- **Concerns:** Source.
- **Test:** such a row: the last id in the cell is one of the row's, and the notice has the count. The same for people and tags.

### 24. A team or an agent is taken for a person

- **Input:** `persons_and_teams` with `{ id: 5, kind: "team" }` while a user 5 exists; `kind: "agent"`; three people in one cell; a user who has left.
- **Wrong:** the record belongs to the wrong user. Or `users` gives only active and pending people, the vendor's default, so records
  of people who left point to nobody.
- **Expected:** only `person` gives a user id; teams and agents are counted; several people are all kept in one documented form.
  `active` of a user comes from the present field (`status`), since `enabled` was removed in 2026-10; a missing one is `bad_answer`, not "left".
  People who left are asked for too.
- **Concerns:** Source, Connector.
- **Test:** those cells; users with and without `status`; a Fake that hides disabled users unless asked.

### 25. Numbers lose digits on the way

- **Input:** a numbers column with `12345678901234567890`, `0.1`, `1234567.89`, `0`, no value; money with `$`, `kr` and a custom unit; an id
  sent as a number above 2^53.
- **Wrong:** the float of `number` is written with other digits; `0` becomes empty, or no value becomes `0`; `$` is stored as a currency code; two ids
  become one.
- **Expected:** the amount comes from the decimal text; empty stays empty; a symbol that is not one certain currency gives no code but a notice;
  an id JSON cannot hold exactly is `bad_answer` (as `idOf` of Pipedrive; the kit does not try it).
- **Concerns:** Source, Connector.
- **Test:** a table of raw JSON texts and expected cells; the id case written into the body as text, as in `harden.test.ts`.

### 26. JSON inside a text goes round the check of depth

- **Input:** `value` or `settings_str`, both texts that hold JSON, with 50,000 nested lists, half a text, `null`, a number, or 3 MB.
- **Wrong:** `readAnswer` counts the levels of the answer only, so the second `JSON.parse` meets them unchecked; a throw makes the whole
  page `bad_answer`, or `cellOf` answers an empty cell without a word, since it catches the overflow.
- **Expected:** typed fields are used where they exist. A `value` that cannot be read empties only its own cell, with a notice; unreadable
  settings give a field without options, with a notice.
- **Concerns:** Source, Connector.
- **Test:** each text in one row of a good page: the other rows are whole, one notice, nothing thrown (`logged` stays empty).

### 27. One formula or mirror column stops the whole board

- **Input:** a board with 6 formula columns (the vendor allows 5 in a request and 10,000 results a minute) and several mirrors.
- **Wrong:** each page is refused, at every size, so the board is never read although its data is plain.
- **Expected:** calculated columns (`formula`, `mirror`, `progress`, `auto_number`, `button`) are not asked for by default and are counted once as
  left out; the columns wanted are named by id, in a variable.
- **Concerns:** Connector, Source. Unconfirmed: the numbers.
- **Test:** a Fake that refuses such a request: the board is read whole, with the notice.

### 28. The kit floods the boards and not the rows

- **Input:** the kit's case `too-many-rows` on an answer of the form `data.boards[0].items_page.items`.
- **Wrong:** `faults.flood` repeats the **first** list of objects it meets, which is `boards`. The case then says nothing about 3,000 items; with 500 rows
  in the board, 3,000 copies may also be so large that the case ends as `too_large` or fills the memory.
- **Expected:** `boards` with more than one member is `bad_answer`; so is a page with more items than asked for (the source judges that). Both have a test of their own. If the case cannot
  run for this vendor, that is a finding for the chain session; the case is not loosened.
- **Concerns:** Tests; Connector.
- **Test:** 1,001 and 3,000 items in one board, on page 1 and on a later page; two boards in an answer for one.

## Low

### 29. The test of the connection says "works" for a token the vendor refuses in a 200

- **Input:** status 200 with `errors: [{ message: "Not Authenticated" }]`, or `data: { me: null }`, for the test operation.
- **Wrong:** `connections.test` looks at the status only (`test.ok(status)`), so the person sees success and the import then fails.
- **Expected:** the source's `account` answers `signed_out` for it. That the button is wrong is a finding for the chain session: the connector
  cannot mend it, `packages/server/src/procedures/connections.ts` would have to read the answer.
- **Concerns:** Connector (`import_account`), Source; `connections.ts` as a finding.
- **Test:** both answers through `askSource(open, 'account')`: `signed_out`, never an account without an id.

### 30. The vendor's error text carries the token or the customer's data

- **Input:** status 200 with `errors[].message` and `extensions.error_data` that repeat the token, the cursor, an item's name or the variables.
- **Wrong:** the text is used as a code, a notice or a log line.
- **Expected:** only our own fixed codes leave the connector; `error` of an operation is never the vendor's word.
- **Concerns:** Connector. The kit's `secrets` sends such an error with status 400 only, whose body nobody reads.
- **Test:** the planted token and a marked name in every text of a 200 error: found in no page, code, state, log line, call record or audit
  row. A token in base64, in pieces or in `\u` escapes stays a known limit of the threat model.

## Dropped: the kit, the runner or the gate covers it already

| Suspicion | Where it is held |
| --- | --- |
| Cursors that never end, repeat, or take turns; empty pages for ever | kit `never-ending`, `repeated-cursor`; `EMPTY_PAGES`, `EMPTY_IN_ALL`, `objectRows` in `run.ts` |
| A wait for ever, or refusals for days | `WAITS_MS` in `run.ts`, `wait.ts`; "A6" in `harden.test.ts` |
| Paths, hosts, schemes, line breaks in a cursor, object key, id or parameter; a next address on another host | kit `hostile-*`, `foreign-next` |
| `{{secret:token}}` in a variable makes the gate send the token | The gate fills placeholders in the address and in headers only, never in a body (`packages/egress/src/request.ts`) |
| Not JSON, half a text, 10,000 levels, an empty 200 | kit `not-json`, `cut-off`, `deep-nesting`, `empty-body` |
| The plain statuses 401, 403, 404, 429, 500, and a hang | kit `http-*`, `hang` |
| U+0000 and broken surrogates; an id that is missing, empty or over 500 characters | kit `bad-text`, `row-without-id`; `ID_CHARS` in `run.ts` |
| Two columns with one title, an empty title, more than 500 columns | `joinFields` (`cells.ts`), `cells.test.ts` |
| One cell over 100,000 characters, more than 250,000 rows or 500 MiB in an object | `run.ts`, counted or stopped with a code (but see row 23) |
| A field added while reading; a stop or a failed save after any page | kit `same-columns`, `stop-every-page`, `save-throws` |
| A connection switched off, removed, swapped, or of another tenant | kit `switched-off`; "A1" in `harden.test.ts` |
| A changed saved state | `isState` in `run.ts`; "A3" in `harden.test.ts` |

Not listed because it is known and has no repair here: a deleted item is not named by a read of changes (the vendor has no such list), and
whether `updated_at` moves when only a link, a comment or a subitem changes is not known. Both belong into the head of the source file.
