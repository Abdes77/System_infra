# TIMPVNS02 · The made-up Notion: protocol, windows, switches

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none skipped, a type check of your two files (the repository's leaves test files out), no file outside the track, and the phases
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify` in this step**: the full run of TIMPVNS07 covers it, and its gate looks for your test file. Stop what you started.

**Reviewer.** Be the vendor: compare the fake with "Notion facts" row by row, and look for places where it is kinder than Notion (an unknown member taken, a wrong cursor taken, a cut not said).

## Outcome

A Notion made of invented data answers as the vendor does and is at least as strict, so nothing the connector sends goes unseen. It can be told to misbehave. The odd tables and most expected cells come in TIMPVNS06.

## Read

- autobuild/SPEC.md Q40.281; autobuild/reports/TIMPVNS01.md, headings "Notion facts" and "Not stated"
- packages/server/test/intake/sources/kit.ts lines 60 to 284 (`SourceFake`, `FakeWorld`, `faults`); fakes/pipedrive.ts, as an example of the form

## Owns

- packages/server/test/intake/sources/fakes/notion.ts and notion-fake.test.ts (new); `- TIMPVNS02:` lines in docs/DECISIONS.md

## Do not change

The kit, its cases, other fakes. No type or file is copied from the vendor's packages.

## Interfaces

Exports: `NOTION_TOKEN`; `makeNotionFake(options?): SourceFake & { log: … }`; `notionFake = makeNotionFake()`, the one the kit runs. `options` lets a test replace the tables and rows and set what is named below. A table is data (columns, rows, what is shared), so that TIMPVNS06 adds tables without touching the protocol.

**It answers** exactly the paths of "Notion facts" on `api.notion.com`: search, databases, data sources, query, property values, users, me. It checks bearer token and `Notion-Version: 2026-12-01` (else 401, 400 `missing_version`). Any other path, method, query name or
**body member, or a member of a wrong type, is a 400 `validation_error`** (also `is_archived`, which the vendor still takes but calls deprecated: we never send it); `posts` has one entry per query path plus search, and its `allows(body)` compares exact member names and types too, not only `JSON.parse`.

**Query.** Rows in the order of `created_time`, ties in an order of their own that is not the order of ids. Filters on `created_time` and `last_edited_time`, `archive_status`, `result_type`. Only the title unless a property is named; an unknown property id is a 400 (the vendor's own behaviour);
an address longer than `longestAddress` (default 8,000 characters) is a 414. `start_cursor` belongs to one filter, sort and property list: with another it is a 400 (another `page_size` is fine). A cursor stands behind a row, not at a number.
The query ends at `queryLimit` (default **150** in place of 10,000): `has_more` false, and **every page of that capped result** says `incomplete`.

**Options and switches**, the switches usable between two pages:
- `incomplete` only on the last page; `request_status` left out when complete; cursors of 2,048 characters; **the order of ties depends on the property list** (no page states that it does not); a 503 for every query over a given `page_size`; an answer that takes longer the larger `page_size` is
- rename a property, swap two names, retype, delete (named afterwards: 400, or by option just left out of the rows), delete and make a new one of the same name, trash a row (also the one a cursor stands behind), create a row, edit a row, stop sharing a table, add and rename an option
- **Property values:** a missing page or property is a 404. A list for title, rich text, people, relation and rollup, with `property_item` beside it (`id`, `type`, nested `next_url`); for a rollup `property_item.rollup` has `function` and `type`: `show_original` gives `array` with `array: []` and the values in `results`; a calculated one gives **relation items** in
  `results` and is `incomplete` until the last page, then `number` or `date`; or `unsupported`, with items in `results` all the same. The items of a rollup may carry another id than the one asked for
- `log` holds method, path, query and parsed body of every request

**The largest table**, about 460 rows at a page size of 100, so that at least three windows are needed. Its first 130 rows share one minute: page 1 then lies in one minute and page 2 needs the vendor's cursor, which the kit's
`expired-cursor` and `repeated-cursor` try. Later: a minute with 60 rows that straddles a window's end, rows with one time each, two rows with times not on the full minute. More rows than any table of TIMPVNS06. Its columns are plain: title, long text, number, checkbox, a link.
**Rows are made by a loop**, not typed: only about ten named rows carry hand-written `cells` (the kit takes rows without), at least one for each column, after the table of TIMPVNS04's brief. One small second table, for sharing and lists.

**Kit members.** `asked(req)` is the `page_size` of a query, null for everything else. `edit` writes `next` into `next_cursor` (with `has_more: true`), empties `results`, and gives `row` a flat `{ id, text }` of each page that it writes back into the page. `ids` and `freeText` name the vendor's members (`id`, `database_id`,
`data_source_id`; `plain_text`, `name`, `title` texts, option names, `message`). `inputs` use every query name. `expireCursors`: every cursor given before is a 400 `validation_error`. `addField` adds a property with a value in each row.
**The kit asks this of every entry of `objects`** (cases `changes`, `bad-text`, `row-without-id`): at least two rows, `raw`, and a `since` of its own whose `ids` are some of the rows, not none and not all; `since.at` lies in the middle of a minute with an edited row before and after it.

## Done when

- the tests talk to the fake over its `answer` and prove the behaviour above, also the refusals; describes `sign-in`, `search`, `databases`, `query`, `shape` (what is refused), `windows` (following the vendor's own method reads every row once after dropping repeats; a capped result says so on every page), `values`,
  `users`, `limits`, `switches` (each option and switch once); each is the outermost describe: the name alone, or the name, a space and more
- `shape` also asserts for every entry of `objects`: two rows, `raw`, a proper `since`
- the largest table needs three windows, and its first page lies in one minute (asserted)
- type check, files outside the track and phases pass

## Out of scope

The odd tables, their cells and the notices (TIMPVNS06); running the kit's cases; anything that follows the code of the connector.
