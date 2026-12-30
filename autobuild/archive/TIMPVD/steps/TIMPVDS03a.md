# TIMPVDS03a · The source `monday`, pure part: fields, options and cells

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**No full `pnpm verify` in this step:** the run of TIMPVDS04 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the status label looked up by the settings' `index` instead of its `id`) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours: the step's tests and the three phases.

## Outcome

Pure functions that turn the vendor's columns into fields and its values into cells. No call, no cursor, no state. Nothing is lost or guessed without a counted notice.

## Read

- docs/design/part-40-vendors/monday-com.md section 5; autobuild/VENDOR_FACTS.md "Columns and values" and "Added at planning" (they win over the note)
- docs/design/part-40-sources.md section 4 with S9 to S11; packages/server/src/intake/sources/define.ts, cells.ts; pipedrive.ts lines 440 to 560 (options, `fieldPage`) and its `notTooMany`, `DESCRIBED`, `PAGE_CHARS`
- packages/server/src/connectors/types/monday.ts "Output" shapes; packages/server/src/connectors/text.ts; fakes/monday.ts (`mondayFake.objects`, `LIST_NOTICES`, `ID_FIELD`); the `- TIMPVDS01b:` lines in docs/DECISIONS.md
- autobuild/HARDENING_LIST.md rows 7, 8, 11, 20, 21, 23 to 27: suspicions, closed here

## Owns

- packages/server/src/intake/sources/monday-cells.ts, packages/server/test/intake/sources/monday-cells.test.ts (both new)
- a member `monday` in packages/server/src/connectors/locales/en.json: the labels of our own fields, read with `connectorText`
- repairs of the connector, the fake and their tests, named in the report; a new operation or input needs its label under `connectors.monday` in both catalogs (added lines only); `- TIMPVDS03a:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the shared lists of TIMPVDS02.

## Interfaces

Exports for 03b to 03d: the fields of a board and of a subitem object, the cells of one row with its notices, `NOTICE_CODES = ['...', ...]` **as one literal list of every notice code of the three source files** (the gate of 03d reads it), and a type made from it, so that no other code can be given.

**Fields.** First ours, column = the vendor's API key: `id`, `name`, `created_at`, `updated_at`, `group` (choice, options from the groups; not on subitems) and, for subitems and multi-level boards only, `parent_item` (reference to the parent's object): from it `read` knows that all levels are asked for. Their `key` has a form no column id can have, so a column with
the id `name` hides nothing. Then the columns, column = title, key = column id. Types and shapes by the table of the note, read from the **typed** members. Settled here:

- the column of type `name` is no field and has no notice (our `name` is the item's). `person`, `item_assignees`, `integration`, `group`, `unsupported` and any type not in the table: type text, their `text`, with `column_type_unknown`; this wins over the note. A link has a second field `<title>_text`; `time_tracking` is in minutes; a country is its code; our id field has the key `item.id` (`ID_FIELD` of the fake)
- status: the option value is the label's `id` in the settings (in the older text form, the map key); the cell is looked up by the value's `index` (in a `BatteryValue`, the entry's `key`), which is that id; the settings' `index` only orders the options. Dropdown by `id`. Both forms of the settings. An option the saved list does not know gives the row's own label and a notice; no label is an empty cell
- **rollup** (a column whose `capabilities.calculated.function` is there and not `NONE`): a leaf's `BatteryValue` has one entry whose `key` we read as that id (our reading of the page), so the leaf keeps its status; leaves of number, date and timeline columns come in their own types. In a column with rollup, a cell with `is_leaf` false is empty and counted (`cells_calculated`); in any other column `is_leaf` is not looked at, since it is false for every item with subitems, on classic boards too, where the value is the item's own. A leaf with no entry is an empty cell without a notice. One with several entries, or whose one key is no option: empty, `cell_unreadable`.
  `read` learns which columns have a rollup from the page itself, since a `SourceField` cannot carry it: each of the `board.columns` in the answer of `import_page` with `all_levels` has `capabilities: { calculated: { function } }`, with `calculated: null` where nothing is calculated; the other pages have no such member, and there no rollup is looked for. So the function for the cells of a row takes the page's columns, not only the saved fields
- timeline and week: two fields, the second named as pipedrive.ts names the end of a range. Date: type `dateTime`; the pair in `value` is UTC: with a time ISO with `Z`, without one the plain day; one that cannot be read empties the cell, with a notice
- links (`board_relation`, `dependency`, the latter under the alias `dependency_ids`): the ids of `linked_item_ids`, joined by `|`, never `display_value` or `text`. `refersTo` only with exactly one target board. **Two or more targets: no `refersTo`, and one notice for the column.** The file head says how a caller resolves the ids: an item's id is found over all objects read, and a target that is no object of the list is a sub-item, archived or hidden board
- people: ids of `kind: "person"`, joined by `|`; teams and agents counted. Numbers: from the decimal text, never the float; the unit is a notice, never a guessed currency
- `mirror`, `formula`, `progress`, `button`, `auto_number`, `last_updated`, `creation_log`, `item_id`, `subtasks`: not asked for, one notice for each kind of reason with the count; `file`, `doc` and `direct_doc` the same (files are TIMPF's). `team`, `world_clock` and `color_picker` by their `text`
- a joined cell ends after a whole id, with a notice for the rest. Maps, never plain objects, for ids from the vendor. Lengths are looked at before members; one index for each row; too many characters on a page are `too_large`

**The notices**, for all source files; the fake's list (TIMPVDS01b) is written from this table. What is known from the columns alone (not asked for, several targets, unit, settings that cannot be read) is given by `fields`, once. `read` gives only what a cell or a row shows, and each cell or row counts once; a list begun anew within a read counts again.
`object` is the object's key; `column` is the column of the field. In `fields` that is the name after `uniqueColumns` over all fields of the board, ours included, so it is never empty and equals the one `joinFields` gives; an empty `column` in a notice makes the runner refuse the whole answer.

| Code | Given by | `object`, `column` | `count` |
| --- | --- | --- | --- |
| `boards_left_out` | `objects` | none | boards of another type on this page (not `sub_items_board`) |
| `calls_needed` | `objects` | object | calls a whole read takes, when over 100 |
| `columns_calculated` | `fields` | object | `mirror`, `formula`, `progress`, `auto_number`, `button` |
| `columns_held_elsewhere` | `fields` | object | `last_updated`, `creation_log`, `item_id`, `subtasks` |
| `columns_with_files` | `fields` | object | `file`, `doc`, `direct_doc` |
| `column_type_unknown` | `fields` | both | 1 |
| `links_to_several_boards` | `fields` | both | target boards |
| `number_unit` | `fields` | both | 1 |
| `settings_unreadable` | `fields` | both | 1 |
| `too_many_fields` | `fields` | object; none from `joinFields` | columns over the limit |
| `option_unknown` | `read` | both | cells with the row's own label |
| `cells_calculated` | `read` | both | parents' cells left empty |
| `cell_unreadable` | `read` | both | cells emptied: a date, a value, a typed member that is not there |
| `teams_left_out` | `read` | both | teams and agents |
| `ids_cut` | `read` | both | links, people or tags left out of a cell that is too long |
| `rows_moved`, `rows_not_compared`, `board_too_long` | `read` | object | TIMPVDS03c |
| `subitems_not_given`, `subitems_not_compared`, `subitems_without_parent` | `read` | object | TIMPVDS03d |

## Done when

- describe `fields`: for every object of `mondayFake.objects` the columns after `joinFields` equal its `columns`, and the notices equal `LIST_NOTICES.fields`; two columns of an unknown type, both without a title, give two notices with two names
- describe `cells`: every row of the boards Every type and Projects, read from the fake's own answer, equals its hand-written `cells`; one row of every column type, empty and full, by a table written by hand; both settings forms, a label renamed, added and switched off after `fields` (row 8)
- describe `calculated`: leaf and parent of status, number, date and timeline; the function `NONE`; every parent cell empty and counted, every leaf value kept; a leaf without a status is empty and not counted; a number column of a multi-level board without a rollup keeps the parent's own value, with `SUM` it is empty and counted; a classic parent with subitems keeps its status, number and date
- describes `links` (row 7, two boards), `dates` (row 11: Auckland, Honolulu, a day without a time), `people` (row 24), `numbers` (row 25), `odd names` (rows 20 and 21), `sizes` (rows 22, 23 and 26: count the looks, not the time), `options` pass
- `NOTICE_CODES` is the list of the table; every code given is in it, with the members the table names; the three phases pass

## Out of scope

Calls, cursors, objects, registration, texts of the notices (03d).
