# TIMPVNS04 · The pure part: columns and cells

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none skipped, a type check of your test file (the repository's leaves test files out) and the phases
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify` in this step**: the full run of TIMPVNS07 covers it, and its gate looks for your test file.

**Reviewer.** Look for a value that becomes an empty or a wrong cell without a count, for two columns that can share a key, and for work that grows without a bound. Write your own rows for it.

## Outcome

One file of pure functions turns Notion's column descriptions into fields and its pages into rows of cells. What cannot be read is counted, never shown as "no value".

## Read

- autobuild/SPEC.md Q40.277, Q40.278; autobuild/reports/TIMPVNS01.md, heading "Notion facts" (value shapes) and "Not stated"; docs/design/part-40-sources.md section 4 (S9, S10); docs/design/part-40-vendors/notion.md section 5
- packages/server/src/intake/sources/define.ts lines 85 to 185, cells.ts (`cellOf`, `choiceCell`, `cleanText`, `isoTime`, `joinFields`), pipedrive.ts (how it uses them), run.ts lines 612 to 653 (what a page must be)

## Owns

- packages/server/src/intake/sources/notion-cells.ts and packages/server/test/intake/sources/notion-cells.test.ts (new); `- TIMPVNS04:` lines in docs/DECISIONS.md

## Do not change

cells.ts, define.ts, notion-ids.ts, any other file. No calls, no clock, no state. The words deal, contact, company and companies are refused by a check in this folder.

## Interfaces

Provides, for TIMPVNS07: `OWN_FIELDS`; `fieldsOf(properties)` → `{ fields, relations: [{ key, target }], notices }`; `propertiesOf(fields)` (the distinct property ids, in order); `rowOf(parts, fields)`, `parts` being the same page as each group of columns gave it, usually one →
`{ kind: 'row', id, created, changedAt, cells, gaps, missing, notices }`, `{ kind: 'deleted', id, created }` or `{ kind: 'other', created }`; `fill(row, gap, items, whole)`. `isPropertyId`, `uuidOf` and `groupsOf` come from notion-ids.ts. A malformed answer throws one error class of this file, which TIMPVNS07 makes `bad_answer`. Names may differ if the report says so.

**Property ids** are used and stored as they arrive. A column whose id `isPropertyId` refuses is left out and counted (`column_not_readable`); the table goes on.

**Own columns, first and in this order:** keys `page:id` (column `id`, text, the `idField`), `page:created_time` (`created_time`, dateTime), `page:last_edited_time` (`last_edited_time`, dateTime), `page:is_archived` (`is_archived`, boolean), `page:url` (`url`, url). `custom: false`. `:` cannot stand in a property id, so no key of a customer can equal ours.

**Fields of a property**: `key` its id, `column` and `label` its name (`joinFields` keeps names apart; an empty name becomes the id), `custom: true`. In the order of the answer, relations last. A second field for: the end of a date, key `<id>:end`, name `<name> (end)`; the currency of a number, key `<id>:currency.EUR`, name `<name> (currency)`.

| Notion type | Field type | Cell |
| --- | --- | --- |
| title, rich_text | text, longText | all `plain_text` joined; joining stops soon after 100,000 characters |
| number | number; money when `format` is a currency | the number; the currency code comes from the key |
| select, status | choice, options by id | saved label by option id, else the row's own name, else the id; a `\|` in it becomes `/` |
| multi_select | multiChoice | the same, joined by `\|` |
| date | dateTime, and its end | a plain date stays `YYYY-MM-DD`; a time becomes UTC (`isoTime`); a time without an offset but with `time_zone` is converted; without both it is empty and counted (`date_not_read`), as is no date |
| people, created_by, last_edited_by | user | ids joined by `\|`; a group's id stands there too and is counted (`person_is_group`); its `name` can be null and is not needed |
| relation | reference | ids in one form joined by `\|`; `refersTo` is set by TIMPVNS07 |
| checkbox, url, email, phone_number | boolean, url, email, phone | the value |
| files | text | the names joined by `\|`; **never an address**, not in a notice either |
| created_time, last_edited_time | dateTime | UTC |
| unique_id | text | `PREFIX-12` or `12`; `number` and `prefix` can each be null: without a number the cell is empty, without a prefix it is the number; a number that is no safe integer throws |
| place | text | `address`, else `name` |
| verification | text | the `state` |
| formula, rollup | other | by its own type: text, number, boolean, date (`start`, or `start/end`); a rollup array: its entries by these rules, joined by `\|`; `unsupported`, `incomplete` or an unknown type: empty and counted (`value_not_read`) |
| button | none | no column |
| any other type | other | empty, counted (`value_not_read`) once per row that has it; no raw JSON |

- Currencies: a constant table of the vendor's names (section 5 of the note) to ISO codes. `dollar`, `krona`, `franc`, `dirham`, `riyal` are not sure, since no page of the vendor says which one is meant, and `bitcoin` has no code: the number stays a number field without a currency column, and `fieldsOf` counts `currency_not_sure` {column}. An unknown format is a number.
- `null` or an empty list is an empty cell and no notice.
- When a table has formulas or rollups, `fieldsOf` gives one notice `computed_columns` {count}: Notion counts at most 25 links in them and a change of theirs does not move a row's time.
- What `groupsOf` leaves over (more than 300 properties, or fewer with long ids), and more than 500 fields: left out and counted (`too_many_columns`), so that no field exists that `read` cannot ask for. More than 20,000 described properties throws before one is looked at.

**Rows.** Values are found **by property id**, never by name: first an index from id to value over all parts; two entries with one id in one part throw. **The title is known by its type `title`, never by the id `title`**: a synced table's title has another id. A property that is not among `fields` is skipped before anything about it is checked (rows of a synced table carry `_external_object_url`, which no schema names). A result that is no `object: 'page'` is of kind `other`; `in_trash: true` of kind `deleted`; every kind needs a `created_time`, a page also `id`, `properties` and `last_edited_time`, else it throws (so does a partial result, `object` and `id` only: the connector needs the right to read content); `archived` rows
are rows. A property asked for and in no part leaves an empty cell and stands in `missing` (property ids).
**A row's id is any text that is not empty after `cleanText`, handed on as it came**: the runner cleans it, and the kit's `bad-text` puts U+0000 and half a surrogate into it and wants the page. No UUID check here. A value whose `type` is not the field's (the column was changed meanwhile) is read by its own type; what then does not fit is empty and counted.

**Gaps**, the values cut at 25: `{ property, column, sure }`. A relation with `has_more: true` is sure; so are more than 25 links. Exactly 25 or more people, exactly 25 mentions in a title or text, a rollup array of 25 are not sure. A relation with `has_more: false` is whole. `fill` replaces the cell by all items (whole) or leaves what is there. For a rollup array it leaves the gap when an item is of type `title` or `rich_text`: the vendor flattens the values, and no page says whether the pieces of one text stay together. What stays: a sure gap is
counted `values_cut`, an unsure one `may_be_cut`, each per column.

Notice codes match `^[a-z][a-z0-9_]{0,39}$`; those of rows name the column by its name in `fields`, those of `fieldsOf` name none but `currency_not_sure`. None sets `object`: TIMPVNS07 adds it to every one. No notice holds a value.

## Done when

- describes `property ids`, `own columns`, `fields`, `text`, `numbers`, `choices`, `dates`, `people`, `relations`, `files`, `formula and rollup`, `other types`, `rows`, `gaps`, `limits`, each outermost: the name, or the name, a space and more
- `property ids`: a column with `%2e%2e` or 10,000 characters is left out and counted, `%3AUP%3C`, `f%5C%5C%3Ap` and `a!b` stay; 300 ids of 60 characters give only the fields that fit
- a table test per row of the table above with an empty, a usual and an odd value
- a title with another id than `title`; a property outside `fields` without an id, or twice, changes nothing
- names swapped between two rows leave every value in its column; `id`, `Due (end)` beside `Due`, `__proto__`, `constructor`, empty and equal names each keep their own cells
- no cell of a files column or of a rollup of files, and no notice, holds a file's address (its host, `X-Amz-`, `expiry_time`); `page:url` and url columns keep theirs; two readings with new file addresses give equal cells
- 100,000 properties, a title of 100,000 pieces, 100,000 options: refused or cut within a second (the test bounds the work by counting, not by the clock)
- type check, files outside the track and phases pass

## Out of scope

Calls, cursors, windows, notices of the lists.
