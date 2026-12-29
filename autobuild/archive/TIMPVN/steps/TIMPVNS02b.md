# TIMPVNS02b · The made-up Notion after a second reading of the vendor's pages

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", a type check, no file outside the track, and the phases `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **No full `pnpm verify` in this step**: the full run of TIMPVNS07 covers it.

**Reviewer.** Open the vendor's pages named below yourself (documentation only) and compare each repaired shape with the page. A place where the fake is still kinder than the vendor is a finding.

## Outcome

An independent reading of developers.notion.com (version 2026-12-01, read 25 December 2026) found places where the fake is kinder than the vendor, or gives shapes it does not have, and one rule of notion-cells.ts that misses a cut. They are repaired before the tables of TIMPVNS06 and the source of TIMPVNS07 are built on them.

## Read

- fakes/notion.ts and notion-fake.test.ts (packages/server/test/intake/sources); notion-cells.ts and its test; autobuild/reports/TIMPVNS01.md, headings "Notion facts", "Not stated"
- Vendor pages, as `.md` under https://developers.notion.com/: reference/pagination, reference/retrieve-database, reference/page-property-values, reference/property-item-object, reference/retrieve-a-data-source, reference/query-a-data-source; and /openapi.json for the forms of values. **Documentation only: no call to api.notion.com, no account, no key, no Notion connector.** What a page says wins over this brief: say so in the report

## Owns

- packages/server/test/intake/sources/fakes/notion.ts, notion-fake.test.ts; packages/server/src/intake/sources/notion-cells.ts and notion-cells.test.ts for the points named below; `- TIMPVNS02b:` lines in docs/DECISIONS.md

## Do not change

The connector, the kit, the strictness of the protocol, the two default tables, their POST paths and the 464 pages of the search. An existing test changes only where it stood on a shape the vendor does not have; name each one and the page in the report.

## Interfaces

Items marked "by option", with short pages and the table that is not readable, are options, off in `makeNotionFake()` (a table's own switch stands on the table); the others hold always. The options' names are yours, list them in the report:

- **Short pages** ("A page can contain fewer items than you requested even when more remain"): every list can give fewer items than asked with `has_more: true` and a cursor, by a fixed seed, and one page with none at all.
- **A table listed but not readable** ("Metadata is omitted for sources the connection cannot read"): it stands in the database's `data_sources`, search does not name it, and its own address and query answer 404.
- **Mentions**: only those of `mention.type` `page` and `user` count for the 25; dates, links and others do not. Past 25 two forms, by option: the piece is left out, or it stays with a poor `plain_text` (`Untitled`).
- **More than 100 pieces** of a title or text, 100 options, 100 files: by option cut at 100 without a sign (the schema has `maxItems: 100`; no page says what happens to more).
- **Empty forms** where a row leaves a value out: a formula is `{type:'number', number:null}`, a button `{}`, a unique_id `{prefix, number}` with nulls, and `created_by`, `created_time`, `last_edited_by`, `last_edited_time` are the row's own. Never `null` for one of these.
- **A calculated rollup** (`number`, `date`) on the property endpoint without `items` given: the fake throws when it is made, since the vendor gives relation items there.
- **A rollup whose relation is hidden**: by option it is left out of the schema with it.
- **A rollup over pages that cannot be read**: by option its property endpoint answers 400 `validation_error`.
- **Encoded ids in `filter_properties`**: by option the fake takes the id encoded once (as today), only twice (`f%255C…`), or both. No page says which one holds; the live check asks.
- **Partial results**: by option one page of `{object, id}` in a query, one data source of `{object, id, properties}`.
- **429 and 529**: by option for the n-th request, with `Retry-After`, the error body as the vendor has it; `retry_guidance` is a list of texts.
- **Members the schema requires** and the fake leaves out: `annotations` on text pieces; `description` on schema properties and options; those of data source, database and bot. `is_archived` goes from the data source: the schema does not have it. Times with seconds stay (harder than the vendor's whole minutes); say so in a comment.

**notion-cells.ts, gaps:** a title or text is an unsure gap with **25 or more** mentions of `page` or `user` (not "exactly 25 mentions"; others do not count), and with 100 pieces or more. 100 or more options or files: the notice `may_be_cut`, but no gap, since the property endpoint gives such a value whole and a call could not fill it. `fill` as before.

**notion-cells.ts, from an attack on it** (1.26 million values, no wrong cell; these remain):
- `vietnamese_dong`, `pakistani_rupee` and `nigerian_naira` are VND, PKR and NGN (reference/property-object, "Number"; the design note has an older list). Compare the whole list of that page with the table.
- `fill` with an item whose own value is a list (a relation or people entry that holds an array) leaves the gap.
- `isAddress` compares hosts without a leading `www.`, on either side, and takes `https:/` with one slash for an address too.
- A list or file names in a row whose field is `url`, `email` or `phone` (the column was changed meanwhile) do not fit: empty and counted `value_not_read`.
- A rollup array of 100 entries or more is an unsure gap, as one of 25 is.

## Done when

- notion-fake.test.ts, new outermost describes `short pages`, `unreadable tables`, `mentions`, `empty forms`, `rollup items`, `encoding`, `partial results`, `rate limits`, each option on and off; every describe it has now still passes
- notion-cells.test.ts, describe `gaps`: 24, 25 and 40 page or user mentions, 40 mentions of dates only (no gap), 99, 100 and 101 pieces, 100 options, 100 files, a rollup array of 100; and one test for each point of the attack above
- type check, files outside the track and phases pass

## Out of scope

Odd tables (TIMPVNS06), the source, the runner's treatment of `Retry-After`.
