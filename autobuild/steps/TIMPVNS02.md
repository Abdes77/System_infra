# TIMPVNS02 · The made-up Notion

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none skipped, a type check of your two files (the repository's leaves test files out) and the phases
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify` in this step**: the full run of TIMPVNS05 covers it, and its gate looks for your test file. Steps TIMPVNS03 and TIMPVNS04 may
run at the same time and own other files: touch none of theirs. Stop what you started.

**Reviewer.** Be the vendor: compare the fake with "Notion facts" row by row, and look for places where it is kinder than Notion (an unknown member taken, a wrong cursor taken, a cut not said). Then check that every row of the
expected data was written by hand and not computed by the code under test.

## Outcome

A Notion made of invented data stands behind the kit. It is at least as strict as the vendor, so nothing the connector sends goes unseen, and it can be told to misbehave.

## Read

- autobuild/SPEC.md Q40.281; autobuild/reports/TIMPVNS01.md
- packages/server/test/intake/sources/kit.ts lines 60 to 284 (`SourceFake`, `FakeWorld`, `faults`); fakes/pipedrive.ts (the example); cases.ts, cases-extra.ts
- the briefs autobuild/steps/TIMPVNS04.md (columns and cells) and TIMPVNS05.md (window rule, notices): the expected cells follow them

## Owns

- packages/server/test/intake/sources/fakes/notion.ts and notion-fake.test.ts (new); `- TIMPVNS02:` lines in docs/DECISIONS.md

## Do not change

The kit, its cases, other fakes. No type or file is copied from the vendor's packages.

## Interfaces

Exports: `NOTION_TOKEN`; `makeNotionFake(options?): SourceFake & { log: … }`; `notionFake = makeNotionFake()`, the one the kit runs. `options` lets a test replace the tables and rows, `queryLimit`, `longestAddress`, and more below.

**It answers** exactly the paths of "Notion facts" on `api.notion.com`: search, databases, data sources, query, property values, users, me. It checks bearer token and `Notion-Version: 2026-12-01` (else 401, 400 `missing_version`). Any other path, method, query name or
**body member, or a member of a wrong type, is a 400 `validation_error`**; `posts` has one entry per query path plus search, and its `allows(body)` compares exact member names and types too, not only `JSON.parse`.

**Query.** Rows in the order of `created_time`, ties in an order of their own that is not the order of ids. Filters on `created_time` and `last_edited_time`, `archive_status`, `result_type`. Only the title unless a property is named; an unknown property id is a 400;
an address longer than `longestAddress` (default 8,000 characters) is a 414. `start_cursor` belongs to one filter, sort and property list: with another it is a 400. A cursor stands behind a row, not at a number.
The query ends at `queryLimit` (default **150** in place of 10,000): `has_more` false, and **every page of that capped result** says `incomplete`. An option makes only the last page say it, and one leaves `request_status` out when complete.

**The largest table**, about 460 rows at a page size of 100, so that at least three windows are needed. Its first 130 rows share one minute: page 1 then lies in one minute and page 2 needs the vendor's cursor, which the kit's
`expired-cursor` and `repeated-cursor` try. Later: a minute with 60 rows that straddles a window's end, rows with one time each, times not on the full minute in two rows. Largest means more rows than any other table.

**The other tables**
- `Projects` in a database with three data sources, two of the same name and one with an empty name; one database that answers 404 while its data source is found by search; a data source whose parent is a page; one search page that repeats a data source of the page before
- every column type of the facts, with empty, long (over 2,000 characters), right-to-left, emoji and `|` values; two options of one name; a date, a date with a time and offset, one with an end; a currency and a `krona` number; an unknown column type
- column names `id`, `created_time`, `Due` (date) beside `Due (end)`, `__proto__`, an empty name, two that differ by case; ids that are encoded (`%3AUP%3C`, `f%5C%5C%3Ap`, one with `%2F`), and by option one that no rule takes (`%2e%2e`)
- a relation with 26 and one with 60 links, `has_more: true` and only 25 of them in the row; 25 people, exactly, and 27 cut to 25 without a sign; a group and a bare id among people; the property endpoint has the whole lists, in pages of `page_size`
- a relation to a table that is not shared: its column is left out of the schema; one whose target is shared; a rollup whose relation is left out; a formula of each type, `unsupported`; a rollup `array`, `incomplete` on the property endpoint
- archived rows (`is_archived`), and by option a row with `in_trash: true`, a `data_source` between the rows, a page without `properties`
- users: a person with e-mail, one without, `name: null`, a bot; pages outside databases (3) in the search for pages

`rows` with `cells` are written by hand after the rules of TIMPVNS04; `notices` are the sums the rules of TIMPVNS04 and TIMPVNS05 give, each with a comment that says which rows make it. `since.at` lies in the middle of a minute with an edited row before and after it.

**Kit members.** `asked(req)` is the `page_size` of a query, null for everything else. `edit` writes `next` into `next_cursor` (with `has_more: true`), empties `results`, and gives `row` a flat `{ id, text }` of each page that it writes back into the page. `ids` and `freeText` name the vendor's members (`id`, `database_id`,
`data_source_id`; `plain_text`, `name`, `title` texts, option names, `message`). `inputs` use every query name. `expireCursors`: every cursor given before is a 400 `validation_error`. `addField` adds a property with a value in each row.

**Switches** of the world, each usable between two pages: rename a property, swap two names, retype, delete (named afterwards: 400, or by option just left out of the rows), delete and make a new one of the same name, trash a row (also the one a cursor stands behind), create a row, edit a row,
stop sharing a table, add and rename an option. `log` holds method, path, query and parsed body of every request.

## Done when

- the tests talk to the fake over its `answer` and prove the behaviour above, also the refusals; describes `sign-in`, `search`, `databases`, `query`, `shape` (what is refused), `windows` (following the vendor's own method reads every row once after dropping repeats; a capped result says so on every page), `values`,
  `users`, `limits`, `switches`; each is the outermost describe: the name alone, or the name, a space and more
- the largest table needs three windows, and its first page lies in one minute (asserted)
- every expected column has a cell in at least one row
- type check and phases pass

## Out of scope

Running the kit's cases (there is no source yet); anything that follows the code of the connector.
