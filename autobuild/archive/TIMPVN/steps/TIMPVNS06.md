# TIMPVNS06 · The made-up Notion: the odd tables and what is expected of them

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when" and in those of notion-fake.test.ts, a type check, no file outside the track, and the phases `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify`
in this step**: the full run of TIMPVNS07 covers it, and its gate looks for your test file.

**Reviewer.** Every expected cell and notice was to be written by hand from the rules, not taken from what the code gives. Work out ten of them yourself, first those of cuts, dates, formulas and currencies. A place where the rule and notion-cells.ts differ is a finding against one of them: say which.

## Outcome

The fake holds one table for each odd thing Notion does, with the cells and counts a right source gives. TIMPVNS07 is built against it.

## Read

- autobuild/reports/TIMPVNS01.md, headings "Notion facts" (value shapes) and "Not stated"; the brief autobuild/steps/TIMPVNS04.md, "Interfaces" (the rules for cells) with the change of autobuild/steps/TIMPVNS02b.md, last paragraph of "Interfaces"; of autobuild/steps/TIMPVNS07.md the part "read", of autobuild/steps/TIMPVNS06b.md the parts "objects", "fields", "users"
- fakes/notion.ts (with the options TIMPVNS02b added, autobuild/reports/TIMPVNS02b.md) and notion-fake.test.ts; kit.ts lines 60 to 195 and the case `notices` (line 1664)

## Owns

- packages/server/test/intake/sources/fakes/notion.ts, added tables and, where a shape is missing, the protocol for it; packages/server/test/intake/sources/notion-fake-tables.test.ts (new); `- TIMPVNS06:` lines in docs/DECISIONS.md
- repairs in notion-cells.ts with a test in notion-cells.test.ts, when the rules and the code differ (`Cell changes:` in the report)

## Do not change

The kit, its cases, the protocol's strictness, the largest table.

## Interfaces

**A new export `fullNotionFake`**, made with `makeNotionFake({ tables, databases, pages, notices, … })` from the two tables of TIMPVNS02 and those below, is what the kit runs in TIMPVNS07. `notionFake` and the defaults of `makeNotionFake()` stay as they are: notion-fake.test.ts fixes their two tables, their POST paths and the 464 pages of their search.

**At most ten tables in `fullNotionFake.objects`, at most two of them with cuts, at most 300 new rows; Berth log stays first and largest**: the page search stops after ten pages, and the kit asks every table many times within 5 s. A table whose columns do not come in the raw order (relations last, date ends, currencies, buttons, hidden relations, renamed columns) sets `sourceColumns` by hand, and `expected` compares it with `joinFields` of `fieldsOf`.

Each table has 2 to 40 rows, a `since` of its own that names all rows edited in or after the minute of its `at`; rows with cuts have different `created` minutes, since the order inside one minute decides which cuts are filled; and `raw` (the kit asks it of every table in `fullNotionFake.objects`, also of those below that are only there for the lists). **The kit's `changes` compares cells too**, and fewer rows on a page leave more calls for each: `since.ids` of the table with cuts names only rows whose cells are the same in both reads.

- `Projects`, a database with three data sources, two of the same name and one with an empty name; one database that answers 404 while its data source is found by search; a data source whose parent is a page; a table listed in the Projects database but not readable (option of TIMPVNS02b); by option, for the tests of TIMPVNS06b, a search page that repeats a data source of the page before; a table that search does not name and only a page in it shows (`parent.data_source_id`)
- **every column type** of "Notion facts" with empty, long (over 2,000 characters), right-to-left, emoji and `|` values; two options of one name; a date, one with a time and offset, one with an end; the number formats `euro`, `dollar`, `krona`, `bitcoin`; an unknown column type
- column names `id`, `created_time`, `Due` (date) beside `Due (end)`, `__proto__` (in `values` and `cells` as the computed key `['__proto__']`: a plain `__proto__:` in a literal makes no member and the cell is never looked at), an empty name, two that differ by case; **none of these odd names stands on a title** (the kit looks for the title by its raw name); ids that are encoded (`%3AUP%3C`, `f%5C%5C%3Ap`, one with `%2F`, one with `!`), and by option one that no rule takes (`%2e%2e`)
- **cuts at 25:** a relation with 26 and one with 60 links, `has_more: true` and only 25 of them in the row; 25 people, exactly, and 27 cut to 25 without a sign; a text with 40 page mentions, in the default form of TIMPVNS02b here and in the other by option in `cuts`; a group (one with `name: null`) and a bare id among people; a `unique_id` without prefix and one without number; the property endpoint has the whole lists, in pages of `page_size`. More of them on one page than there are calls, so that some stay cut
- **a synced table**: its parent is `{type:'data_source_id', data_source_id, database_id}`, its title's id is not `title`, and its rows carry `_external_object_url`, a property the schema does not name (no field, no notice)
- a relation to a table that is not shared: its column is left out of the schema; one whose target is shared; a rollup whose relation is left out; a formula of each type, `unsupported`; a rollup `array` of 25 entries, more on the property endpoint, one of numbers (filled) and one of texts (stays cut); on that endpoint also
  a calculated rollup that is `incomplete` and gives relation items (the connector asks for 100 a page and the fake says `incomplete` only while more follow: more than 100 items), and one that is `unsupported` with items: neither's items are its values
- **by option only, never in `fullNotionFake.objects`**: a wide table of 130 properties (two groups) with a crowded minute of 12 rows, exported as data for `makeNotionFake({ tables: … })`. The kit's `bad-text` and `row-without-id` change the first row in **one** answer only; two groups of columns could then never agree, and the case would fail with a right source
- archived rows; by option a row with `in_trash: true`, a `data_source` between the rows, a page without `properties`
- users: a person with e-mail, one without, `name: null`, a bot; pages outside databases (3) in the search for pages

**Filler rows come from a loop without `cells`.** Hand-written `cells` stand on the named odd rows only, at least one for each column. **`notices` are the sums of the pages of rows only**, each `{ code, object, column?, count }` with `object` the table's key and `column` its column name, and a comment that says which rows make it. Notices of the
lists (`pages_outside`, `bots_left_out`, `relation_hidden`, `computed_columns`, …) do **not** belong there: the kit counts only those of `read`. They are exported as `listNotices`, by list, for the tests of TIMPVNS06b.

## Done when

- describes `tables` (what the lists and schemas show), `odd rows`, `cuts`, `wide` (the table by option; asserts that `fullNotionFake.objects` has no table of more than 100 properties), `expected`; `expected` checks that every column has a cell in at least one row (`Object.hasOwn`, not `in`: every object answers yes to `'__proto__' in`), that every notice's column exists, and that `rowOf` of notion-cells.ts gives the hand-written cells for the rows that need no further call
- the tests of TIMPVNS02 pass unchanged; type check, files outside the track and phases pass

## Out of scope

The source; the kit's cases.
