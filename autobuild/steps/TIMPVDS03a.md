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
them named here: the status label looked up by `id` instead of `index`) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours: the step's tests and the three phases.

## Outcome

Pure functions that turn the vendor's columns into fields and its values into cells. No call, no cursor, no state. Nothing is lost or guessed without a counted notice.

## Read

- docs/design/part-40-vendors/monday-com.md section 5; autobuild/VENDOR_FACTS.md "Columns and values" and "Added at planning" (they win over the note)
- docs/design/part-40-sources.md section 4 with S9 to S11; packages/server/src/intake/sources/define.ts, cells.ts; pipedrive.ts lines 440 to 560 (options, `fieldPage`) and its `notTooMany`, `DESCRIBED`, `PAGE_CHARS`
- packages/server/src/connectors/types/monday.ts "Output" shapes; packages/server/src/connectors/text.ts; fakes/monday.ts
- autobuild/HARDENING_LIST.md rows 7, 8, 11, 20, 21, 23 to 27: suspicions, closed here

## Owns

- packages/server/src/intake/sources/monday-cells.ts, packages/server/test/intake/sources/monday-cells.test.ts (both new)
- a member `monday` in packages/server/src/connectors/locales/en.json: the labels of our own fields, read with `connectorText`
- repairs of the connector, the fake and their tests, named in the report; a new operation or input needs its label under `connectors.monday` in both catalogs (added lines only); `- TIMPVDS03a:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the shared lists of TIMPVDS02.

## Interfaces

Exports for 03b and 03c: the fields of a board and of a subitem object, the cells of one row with its notices, `NOTICE_CODES = ['...', ...]` **as one literal list of every notice code of the three source files** (the gate of 03c reads it), and a type made from it, so that no other code can be given.

**Fields.** First ours, column = the vendor's API key: `id`, `name`, `created_at`, `updated_at`, `group` (choice, options from the groups; not on subitems) and, for subitems and multi-level boards only, `parent_item` (reference to the parent's object): from it `read` knows that all levels are asked for. Their `key` has a form no column id can have, so a column with
the id `name` hides nothing. Then the columns, column = title, key = column id. Types and shapes by the table of the note, read from the **typed** members. Settled here:

- status: option value and cell both by `index`; dropdown by `id`; both forms of the settings. An option the saved list does not know gives the row's own label and a notice; no label is an empty cell
- **rollup** (a column whose `capabilities.calculated.function` is there and not `NONE`): a leaf's `BatteryValue` has one entry whose `key` is the index of its label, so the leaf keeps its status; leaves of number, date and timeline columns come in their own types. A cell with `is_leaf` false is empty, one counted notice for each such column. A leaf with several entries, or none that is an option: empty, with a notice
- timeline and week: two fields, the second named as pipedrive.ts names the end of a range. Date: type `dateTime`; the pair in `value` is UTC: with a time ISO with `Z`, without one the plain day; one that cannot be read empties the cell, with a notice
- links (`board_relation`, `dependency`): the ids of `linked_item_ids`, joined by `|`, never `display_value` or `text`. `refersTo` only with exactly one target board. **Two or more targets: no `refersTo`, and one notice for the column.** The file head says how a caller resolves the ids: an item's id is found over all objects read, and a target that is no object of the list is a sub-item, archived or hidden board
- people: ids of `kind: "person"`, joined by `|`; teams and agents counted. Numbers: from the decimal text, never the float; the unit is a notice, never a guessed currency
- `mirror`, `formula`, `progress`, `button`, `auto_number`, `last_updated`, `creation_log`, `item_id`, `subtasks`: not asked for, one notice for each kind of reason with the count; `file` and `doc` the same (files are TIMPF's). An unknown type: its `text`, with a notice
- a joined cell ends after a whole id, with a notice for the rest. Maps, never plain objects, for ids from the vendor. Lengths are looked at before members; one index for each row; too many characters on a page are `too_large`

## Done when

- describe `cells`: one row of every column type, empty and full, by a table written by hand; both settings forms, a label renamed, added and switched off after `fields` (row 8)
- describe `calculated`: leaf and parent of status, number, date and timeline; the function `NONE`; every parent cell empty and counted, every leaf value kept
- describes `links` (row 7, two boards), `dates` (row 11: Auckland, Honolulu, a day without a time), `people` (row 24), `numbers` (row 25), `odd names` (rows 20 and 21), `sizes` (rows 22, 23 and 26: count the looks, not the time), `fields`, `options` pass
- every code given is in `NOTICE_CODES`; the three phases pass

## Out of scope

Calls, cursors, objects, registration, texts of the notices (03c).
