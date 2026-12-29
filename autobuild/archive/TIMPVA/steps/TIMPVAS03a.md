# TIMPVAS03a · The pure part: columns and cells

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none failed, skipped or todo, a type check of the test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too. No full `pnpm verify` here: the run at the end of TIMPVAS04 covers it (order 159).

**Side by side.** This step needs nothing of TIMPVAS01 or TIMPVAS02 and shares no file with them. `ab.mjs` issues one step at a time, so a second builder may do it ahead in a git worktree of its own while TIMPVAS01 or TIMPVAS02 is built, and its two files are brought in when this step is issued. Therefore it writes nothing in docs/DECISIONS.md: its decisions
stand in its report under `## For DECISIONS`, and TIMPVAS03 carries them over. It runs no phase while a full verify runs in the container.

**Reviewer.** You did not see the work; feed it shapes the brief does not name. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.

## Outcome

Everything that needs no call stands in one pure file with table tests: which columns a table has, and what stands in each cell.

## Read

- autobuild/SPEC.md Q40.267, Q40.268; docs/design/part-40-sources-review.md section 1 (V3, V7, V8); docs/design/part-40-sources.md section 4 (cells, S9, S10)
- `curl -sS https://airtable.com/developers/web/api/field-model.md` (documentation, the form of every type and its options; if it does not open, docs/design/part-40-vendors/airtable.md)
- packages/server/src/intake/sources/define.ts, cells.ts, table.ts; packages/server/test/intake/sources/cells.test.ts (the form of the tests)

## Owns

packages/server/src/intake/sources/airtable-cells.ts, packages/server/test/intake/sources/airtable-cells.test.ts (both new)

## Do not change

Everything else. The file is not imported by index.ts: it registers nothing.

## Interfaces

Pure: no call, no clock, no module state; nothing throws whatever it is given. Members are read with `Object.hasOwn`: a field may be named `__proto__`. `pnpm check` refuses the bare words deal, contact, company, companies in code and strings of src.

- `airtableFields(base, table, tables): { fields: SourceField[]; notices: SourceNotice[] }`: `table` and `tables` as `import_tables` gave them, `table` one of `tables`
- `airtableRow(record, fields): { id: string; cells: Cell[]; notices: SourceNotice[] } | null`: the cells in the order of `fields` (the **saved** answer of `fields`), `null` for a record without a text id or without an object `fields`
- `attachmentsOf(record, fieldIds): { id: string; name: string; size: number | null }[]`

### Columns

First `id` (key = column = label, `custom` false, text). Then every field of the schema in its order: key = field id, column = label = its name (an empty one stays empty here: `joinFields` names it), `custom` true. Only after the last of them `createdTime` (`custom` false, dateTime) and then all extra columns (currency, names, e-mails) in the order of their fields, `custom` true:
`joinFields` keeps the first 500, Airtable allows 500 fields a table, and what we made up must not push out what the customer has. The answer to `fields` may hold 1,000 items and 500 people fields would make 1,502: the list is cut at 1,000, the rest counted in the notice `too_many_fields` (`joinFields` adds one of its own for the others).

| Airtable type | `type` | Cell |
| --- | --- | --- |
| singleLineText; multilineText, richText | text; longText | the text |
| email, url, phoneNumber | email, url, phone | the text |
| number, percent, rating, duration, count, autoNumber | number | the number as it came: a percent as its fraction, a duration in seconds |
| currency | money, then `<name>_currency` (key `<id>:currency`), type currency | the number; the code, only where the amount is not empty |
| checkbox | boolean | `true`; missing is empty (Airtable leaves out `false`, so "not ticked" and "never touched" are one) |
| date; dateTime, createdTime, lastModifiedTime | date; dateTime | `isoTime` (the last two may be a plain date) |
| singleSelect, externalSyncSource; multipleSelects | choice; multiChoice | `choiceCell` |
| singleCollaborator, createdBy, lastModifiedBy; multipleCollaborators | user, then `<name>_name` (text) and `<name>_email` (email), keys `<id>:name`, `<id>:email` | ids; names; addresses (both optional at Airtable) |
| multipleRecordLinks | reference | the record ids |
| multipleAttachments | other | the file names |
| barcode; aiText | text; longText | `.text`; `.value` only when `state` is `generated` |
| formula, rollup | by `options.result.type`, by this table, with its extra columns; without a result type text | the value by that type |
| multipleLookupValues | by the result type: selects multiChoice, links reference, people user with the two extra columns, else text | each entry by the result type, joined |
| button, manualSort | no column | |
| any other (new types may come) | other | `cellOf`: JSON text |

- **Joining.** Several values are joined by `|`; a `|` inside one is written `/`. The lists of ids, names and addresses of one people field keep their places, an unknown one is empty between two `|`; all empty is `null`. Nothing at all is `null`, never an empty text.
- **Options.** `{ value: name, label: name }` with `|` written `/` in the label: a cell holds names, not ids. Formulas that give a select have none unless `result.options` names them. A name without an option stays itself.
- **References.** `refersTo` `<base>:<linkedTableId>` only when that table is among `tables`; else left out. A link to the own table is allowed.
- **Currency.** `read` sees only the saved fields, so the code travels as the one option of the `_currency` column, `{ value: 'EUR', label: '€' }`. From `options.symbol`: three capitals known to `Intl.supportedValuesOf('currency')`, or a sign of one currency (`€` `£` `zł` `₹` `₺` `₴` `₪` `₩`). A bare `$`, `kr` or `¥` is not clear: no option, empty cells, notice `currency_not_read`; the person chooses later.
- **Wrong kinds.** A value of another kind than its type goes through `cellOf` for text and is empty for number, date and boolean, with the notice `odd_cells`. A computed value given as a list although the schema says one value: joined.
- **What decides.** `airtableRow` has only the saved fields: `type`, the suffix of the key, options; Airtable's own type is not there (`fieldOf` in run.ts drops it) and must not be missed. So the **form of the value** decides beside the saved `type`: an object with `state` is AI text; one with `text` and no `state` a barcode; a list of `{ id, filename }` attachments; `{ error }` or `{ specialValue }` without `state` is `error_cells`, in **any** column.
  Those two are not documented by Airtable (comment: pyairtable 3.5.1 expects them for computed fields).

### Notices (code, `column`, `count`; never a text of the customer beside the column's name)

Of the fields: `field_broken` (`isValid: false`, no column), `field_left_out` (button, manualSort), `field_unknown` (any other type), `currency_not_read`, `percent_as_fraction`, `duration_in_seconds`. Of the rows, one per code and column with its count: `error_cells` (alone or in a list: empty), `ai_not_ready` (state neither `generated` nor `empty`), `odd_cells`.
A notice for a field without a column has no `column`, only the count. So has every notice, of fields and of rows, for a field without a name, since `noticesOf` in run.ts refuses an empty column and one unnamed field would make the whole answer `bad_answer`. **Whether it has a name is judged by `label`**, after `cleanText`: `label` stays empty, while in the saved fields that `airtableRow` gets `joinFields` has already made `column` a `column_<n>`. A notice is always about the field's own column, never about an extra one.

## Done when

- describes of airtable-cells.test.ts: `columns`, `cells` (one line per row of the table above: full, missing, null, of a wrong kind), `lists`, `currency`, `computed`, `people`, `notices` (also an unnamed percent field, and an error cell in it: `airtableRow` on the output of `joinFields`, not on that of `airtableFields`), `hostile` (`__proto__`, 100,000 characters, deep, a schema that is no object, 500 fields with people and currency among them: every one of the customer's own but the last kept by `joinFields`, 500 people fields: 1,000 items and the count; 100 records of 500 fields in under 200 ms of CPU); expected texts typed by hand
- autobuild/reports/TIMPVAS03a.md has `## For DECISIONS`; the three phases pass

## Out of scope

Calls, cursors, the registry, a DECISIONS line.
