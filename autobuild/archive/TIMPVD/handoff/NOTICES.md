# What the source `monday` says, for the screens of TIMPVW

Written by TIMPVDS03d. Sources: `packages/server/src/intake/sources/monday*.ts`.

A notice is `{ code, object?, column?, count }`, never a cell's text. Its sentence is `connectors:importNotices.<code>` (en and ar-XB), with
`{{count}}` where it helps. `objects` and `fields` give notices with the list, `read` with each page: add up those of `read` by `code` and
`column`. `object` is a board's id, or `<parent>.<child>` for its subitems.

| Code | Question, about | What the person should do |
|---|---|---|
| `boards_left_out` | objects | nothing; documents and custom objects are not boards of items |
| `calls_needed` | objects, object | check the plan's calls a day before starting; see below |
| `columns_calculated` | fields, object | build the calculation here if needed |
| `columns_held_elsewhere` | fields, object | nothing; the subitems are a table of their own |
| `columns_with_files` | fields, object | save the files from monday.com if needed |
| `column_type_unknown` | fields, column | look at the column after the import |
| `links_to_several_boards` | fields, column | connect the linked records after the import; see below |
| `number_unit` | fields, column | set the currency or unit of the field |
| `settings_unreadable` | fields, column (objects for the subitems column) | check choices, links or the table of subitems |
| `too_many_fields` | fields, object | remove columns in monday.com and read again |
| `option_unknown` | read, column | add the choice to the field, or correct the cells |
| `cells_calculated` | read, column | nothing; the parts are imported as subitems |
| `cell_unreadable` | read, column | check the cells in monday.com; also cells for which it gave no value at all |
| `teams_left_out` | read, column | add a person in place of the team if needed |
| `ids_cut` | read, column | add the missing links, people or tags after the import |
| `rows_moved` | read, object (for subitems: counts parents) | "at most" so many are missing (edited or deleted rows count too, and those monday.com counts but did not give); import again when quiet |
| `rows_not_compared` | read, object (for subitems: counts parents) | compare with the board in monday.com; 1 and no rows: the answer was empty, or the board was and monday.com gave no count |
| `board_too_long` | read, object; then `too_large` | divide the board into smaller groups or boards, import again |
| `subitems_not_given` | read, object | import again if those subitems should be there |
| `subitems_not_compared` | read, object (counts parents) | compare their subitems with monday.com |
| `subitems_without_parent` | read, object | link them by hand |

## The calls a read takes

- A board: one for the fields, one for a first page of 100 rows, then one for each 500 rows or fewer. `calls_needed` gives the number beforehand
  when the pages alone are over 100. Each dearer row lowers the page, so the number can be higher.
- Subitems: one for each 100 parents, or fewer, and one for each 100 subitems monday.com cut from its nested list. A parent with many
  subitems makes the source ask for fewer parents, down to one, for the rest of that object.
- A board over 100 calls (from 48 where the account's budget pays one page a minute) is read group by group. Over 1,500 calls for a group (or a board read as one), or over 250,000 rows, it is refused.

## What TIMPVW has to bound or know

- The vendor limits the calls of a day by plan (Free 200, Basic and Standard 1,000, Pro 10,000 are the design note's figures), and no header
  shows what is left. The design's "stop at half" can only be held by the caller, which counts its calls against the plan's tier. The tier is
  `account.tier` of the operation `import_account`; the source's `account` question gives id and name only.
- After `too_large` the runner keeps the smaller size for the rest of the object, so a read can take far more calls than `calls_needed` said.
  The pages of cut subitems keep their own smaller limit too.
- `rows_moved` is "at most". For a subitem object it counts parents, each of which may have had many subitems. One item with more than 3,000
  subitems, or with more than 2,000 that monday.com cut from its list, stops its object with `too_large`.
- Links: a cell holds the vendor's ids joined by `|`. An item's id is unique in the account, so resolve it over all objects read, not only
  `refersTo`. A column with two or more target boards has no `refersTo`. An id found nowhere is a row of an archived or hidden board, or one
  the person of the token cannot see.
- `parent_item` of a subitem object names rows of the parent board; of a multi-level board, rows of the same object.
- What changed is `full`: each read of changes costs a whole read.
