STATUS: DONE

# TIMPVDS01b · The made-up monday.com

No request to `api.monday.com`, no account, no key. The fake is `packages/server/test/intake/sources/fakes/monday.ts`, its test `packages/server/test/intake/sources/monday-fake.test.ts`.

**Not proven here:** the kit itself has not run against the fake, because there is no source yet (03d does that). The expected cells are written by hand; the test compares ids, names, times, groups, parents, columns and the counts of the notices with what the fake answers, not the cells of the other columns.

## Done when

1. **describe `documents`.** The three refusals of `allows`, and each of the 13 documents without an error in `validate(buildSchema(SCHEMA), parse(text))`. The seven planted faults are refused: `groups` twice without the alias, `country` with two types, a variable not used, one not declared, a missing bracket, `hierarchy_type:`, `$limit: Int`. A script compared `DOCUMENTS` with the brief's block: `same as the brief: true 13`. Beyond the brief, `graphql` executes each document over the fake's answer, so an answer has exactly the members asked for, of their types.
2. **The other twelve describes pass.** The gate's test command gave exit 0: 100 passed, 0 failed, 0 skipped (`documents` 25, `sign-in` 4, `boards` 6, `items` 11, `groups` 3, `links` 2, `subitems` 6, `levels` 6, `users` 3, `changes` 2, `limits` 18, `world` 10, `edit` 4).
3. **The table** is below.
4. **Type check and phases.** The gate's `tsc` line: exit 0. `typecheck` ok in 70.7 s, `lint` ok in 24.0 s, `check` ok in 72.8 s.
5. **docs/DECISIONS.md** has the two lines asked for, and a third (see Deviations).

The gate's counts of added and removed lines pass: package.json `1 0`, pnpm-workspace.yaml `2 0`, pins.mjs `2 0`, pnpm-lock.yaml `12 0`. No full `pnpm verify`, as the brief says.

**Planted faults.** Fifteen, one at a time, each turned at least one test red, and the file was restored: a null list without its error; a list cut without the switch; the ids cut too; the sub-item board paged; multi-level boards listed by default; inactive users by default; a rollup without `CALCULATED`; text on a link; a leaf's status as `StatusValue`; a cursor's hour counted from its own page; `Bearer` taken; a third member taken; `t` always on `minuteRate`; a move that leaves the time; 100 items by default. After them only comments of the fake changed, and the tests ran again.

**A fault the tests found.** Boards shared one list of labels, so a label renamed on one board changed on others. Each board and column now has its own.

## Behaviour and its source

"Facts" is autobuild/VENDOR_FACTS.md, with the section and row. "Page" is a page of developer.monday.com read in this step that has no row there.

| Behaviour of the fake | Source |
| --- | --- |
| `POST /v2` on `api.monday.com`; anything else 404 | Facts, Address: Address; the 404 assumed |
| Bare token; 401 `Unauthorized` | Facts, Address: Personal token header; Errors: 401 |
| 400 `API_VERSION_REQUIRED` without a version or with an invalid one | Facts, Address: Missing or invalid header |
| A version after `2027-01` refused | assumed (none exists yet) |
| 400 `Bad request` for a body outside the set or not JSON | Page: error handling; stricter than the vendor, on purpose |
| IDs only as text, no null for `cursor` or `columns` | stricter than the vendor, on purpose |
| Errors inside a 200 with `extensions.code`, partial data beside them | Facts, Errors: Shape |
| 429 for concurrency, minute, budget, address | Facts, Added at planning: the error table |
| 200 for the field limit, the day and one query too costly | assumed; the other form by a switch |
| `Rate Limit Exceeded` as a code | assumed: the page has the words, not the code |
| Older form `error_code`, `error_message` | assumed (HARDENING_LIST row 2) |
| `Retry-After`, `retry_in_seconds` | Facts, Errors: Waiting; the numbers of seconds assumed |
| Boards newest first; `state` active by default, for `boards(ids:)` too | Facts, Boards: `order_by`, `state` |
| Multi-level boards hidden unless `hierarchy_types` names them | Facts, Boards: Multi-level in default list (the pages disagree; the harder reading) |
| At most 100 boards a page; a shorter page by a switch | assumed (Facts: Largest `limit`, not confirmed) |
| A board that is gone, archived or hidden is an empty list | Facts, Boards: `state`, `board_kind`; the empty list assumed |
| The hidden board of subitems is in the list of boards, type `sub_items_board` | Facts, Boards: `type`; that it is listed assumed |
| `boards(ids:)` answers for a sub-item board | assumed (Facts, Added at planning: subitem board ID) |
| `items_page` of a sub-item board is `InvalidArgumentException` | Facts, Subitems: Reading the sub-item board itself (not confirmed) |
| Limit of `items_page` 1 to 500 | Facts, Items: `items_page` limit; the error assumed |
| Cursor dead 60 minutes after the first page of its list; null at the end | Facts, Items: Cursor life, End |
| `CursorExpiredError`, `CursorException` | assumed: found in reports of users, on no page |
| A cursor belongs to one board, group and scope; crossing by a switch | assumed (no page says; HARDENING_LIST row 4) |
| A cursor takes another `limit` | assumed |
| A live list; a cursor is a place, or a row by a switch | assumed (Facts, Items: Order, no promise of stability) |
| `items(ids:)` 25 by default, 101 ids refused, inactive left out | Facts, Added at planning: Root `items(ids:)`; the error assumed |
| `groups(ids:)` pages one group; a group that is gone is an empty list | Facts, Added at planning: `Group` has `items_page`; the empty list assumed |
| Subitems nested; all levels below on a multi-level board | Facts, Subitems: Classic, Multi-level |
| `subitems` cut without a word, ids whole | assumed possible (Facts, Subitems: Complete read, not confirmed) |
| `subitems` null beside `FIELD_LIMIT_EXCEEDED` | Facts, Subitems: Field concurrency limit |
| Subitems of a deleted board are none | Facts, Added at planning: "Returns empty result"; empty `subitems_ids` assumed |
| Lower levels only with `allItems` | Facts, Items: `hierarchy_scope_config` |
| `text` null for connect, dependency, subitems, mirror | Facts, Columns: the line below the table |
| Rollup column absent without `CALCULATED`, for leaves too | Facts, Added at planning: `column_values(capabilities:)` |
| Status with rollup is a `BatteryValue`, for a leaf one entry | Facts, Added at planning: `BatteryValue`; its `text` null assumed |
| `NONE`: a plain column with its own type | Facts, Added at planning: the function `NONE`; type and presence assumed |
| `is_leaf` false for each item with subitems, classic too | Facts, Added at planning: Rollup |
| A value's `index` is the label's `id`; the settings' `index` is the order | Facts, Added at planning: two numbers |
| Settings as one text in the older form | assumed; by a switch |
| `value` of a date in UTC, the rest in the person's zone | Facts, Added at planning: A date column's `value`; the shifted `date` assumed |
| The empty form of each type | Page: the reference page of each type; `item_assignees`, `direct_doc`, `group`, `unsupported` have none, assumed |
| `name` and `auto_number` not in `column_values` | Page: column types for `auto_number`; `name` assumed |
| More than five formula columns refused | Facts, Columns: Formula limits; the error assumed |
| Asking no column, or an archived one, gives no value | assumed |
| `items_count`: every level, or the top only | assumed both ways (Facts, Added at planning: `items_count`) |
| Users: inactive hidden by default, at most 1,000 | Facts, Users: Who is returned, Paging |
| `updated_at` with `Z` or an offset | Facts, What changed: `updated_at` format |
| A move, also of group, sets `updated_at` | assumed; a switch leaves it alone |
| `complexity { query }`; cost by rows asked | Facts, Limits: `complexity` field; the sum assumed |
| Budget 10,000,000, one query 5,000,000, 2,500 calls (Pro) | Facts, Limits: Query complexity, Per minute, Calls per minute |
| The two headers, `q`, `w=60`, when `t` stands | Facts, Added at planning: `RateLimit-Policy` |
| A query over the budget leaves `r` as it was | assumed |

## For the steps after this one

- `mondayWorld()` gives the world with its `switches`, `clock` (`follow` ties it to the kit's clock), `fail` and `asked`. `switches.rewrite` changes any answer: rows 2, 3 and 28 of the hardening list need it.
- `LIST_NOTICES` holds what `objects` and `fields` must say. The kit compares only the notices of `read`, which are `mondayFake.notices`.
- **TIMPVDS03a:** the documents ask no typed member for the old `person` column, so its person's id cannot be read. The fake expects its text and `column_type_unknown`. The same holds for `group`, `integration` and `unsupported`; an `integration` is always empty.
- **TIMPVDS03a:** the multi-level guide says of `battery_value` that `key` is "the label ID/index", which supports our reading of it.

## Deviations:

- **A third line in docs/DECISIONS.md.** The briefs leave some cells open, so I chose: a link has a second field `<title>_text`, tracked time is in minutes, a country is its code, the vendor's `name` column is no field beside ours, a pending user is not active. 03a may settle them otherwise and repair the fake.
- **`idField` is `item.id`** (`ID_FIELD`): the brief of 03a wants a key no column id can have and names none.
- **`asked` gives the number of ids for the document `items`**, which has no `variables.limit`.
- **The body must be written as `JSON.stringify` writes it**, so that a name given twice cannot hide a second query.
- **Two boards of subitems and twelve objects** instead of one and about ten: the crossed keys of row 9 need two pairs.

## Skipped:

None. This step has no live check.

## Existing code (rule 14)

The step needs a GraphQL parser and validator: `graphql` 17.1.0 (MIT, no dependencies), named by the brief, is used in the test only. The fake is our own; nothing was copied. The vendor's public pages were read, and one web search was made for the words of the expired-cursor error.
