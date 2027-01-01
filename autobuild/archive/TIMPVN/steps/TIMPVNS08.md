# TIMPVNS08 · Harden

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in each describe `H1` to `H14`, all tests of both test folders, the figures, the report's table, the types, the files outside the track and the phases, run as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`. **No full `pnpm verify` in this step**: only files of the track change here, their tests run in the gate, and the full run of TIMPVNS09 covers the step; its gate looks for your test file.

**Reviewer.** Independent: you saw neither the code being written nor these attacks. Read connector and source as someone with a Notion account who wants another host, another path, another tenant's data, an endless read, a leaked token, or a table that is short without a word. Write your own attacks first, then compare with H1 to H14. After a change: the tests of both folders and the phases.

## Outcome

Fourteen groups of attacks were tried by tests that stay. What broke is repaired, what remains is named as a known limit.

## Read

- connectors/types/notion.ts and, in intake/sources, notion.ts, notion-lists.ts, notion-window.ts, notion-cells.ts, notion-ids.ts; the exports and options of fakes/notion.ts; the names of the tests in notion*.test.ts; of the reports TIMPVNS01 to TIMPVNS07 with 02b and 06b, and of autobuild/PLAN_REVIEW.md, only what they call deviations, open or not stated, and the findings of their reviews; packages/server/test/intake/sources/harden.test.ts (A1 to A8: the pattern); docs/THREAT_MODEL.md, the part on connectors
- kit.ts leaves untried: cursors of `objects`, `fields`, `users`; hostile ids in `objects` and `fields`; a column renamed or deleted; the token in **keys** (Notion's column names are keys); a refusal or fault on the second call of a page

## Owns

- packages/server/test/intake/sources/notion-harden.test.ts (new)
- repairs in connectors/types/notion.ts, intake/sources/notion.ts, notion-lists.ts, notion-window.ts, notion-cells.ts, notion-ids.ts, fakes/notion.ts and their tests, each with a test here; `- TIMPVNS08:` lines in docs/DECISIONS.md

## Do not change

The kit, cases, runner, `call.ts`, egress, other sources. A hole there is a finding for the orchestrator with file and line.

## Interfaces

Each group is one outermost describe, `H1 …` and so on. Assert codes, handed requests and the ids that came, not only that something failed. **Do not repeat what a test of TIMPVNS03 to TIMPVNS07 proves**: cite that test by name in `## Looked at` and spend the time on what is new; each group has at least one new attack in this file.
Each `it` takes under one second alone (vitest stops it at 5 s, and docs/HOWTO.md "Keep pnpm verify under its limit" forbids to raise that or cut rounds later).

- **H1 windows at real size.** Through the runner, one or two cases only: a minute of 3,000 rows between others, limit 10,000. The rest on notion-window.ts with rows in memory (its `real size` has the borders: 9,999 anywhere and 10,000 in the last minute whole; 10,000 at the start or in the middle, and 10,001 anywhere, `refused`). The longest cursor of ours; held rows do not use up the 250,000 rows of an object.
- **H2 the end.** Contradicting ends of the page call at every page of a read: only `has_more: false` with a complete status, or with none (the connector takes a missing one as complete), ends it. `incomplete` on every page of a capped result, and only on the last.
- **H3 rows that move.** Trash the row behind a cursor, with a vendor that answers 400 and one that goes on quietly; make rows in the minute being read; edit rows; two reads of changes one after the other with edits between: together nothing is missing.
- **H4 columns that change** between two pages: renamed, two names swapped, retyped, deleted (400, and just absent, also in a table of a name and one more column), deleted and made again under the old name, a related table no longer shared. No value in a wrong column, no endless repeat: two reads in a row end.
- **H5 hostile ids.** `../users`, `%2e%2e`, a foreign address, `{{secret:token}}`, a UUID with a line break or `/query` behind it, as data source, database, parent, page, relation and property ids, through `objects`, `fields`, `users` and `read`. No request is formed by them; one odd column costs one column.
- **H6 values that go into the next request.** `next_cursor` and `created_time` as an object, a list, a placeholder, `[secret]`, 100,000 characters, a time with a tail, years ahead; our own cursor with each member replaced, also those of `objects`, `fields` and `users`, and a cursor of one table used for another. Generated bodies stay within the exact shape.
- **H7 the second call of a page.** On property values: foreign `next_url`, repeated cursor, items of another property (the call is `bad_answer`, but not for a rollup; the page is handed on with the gap counted, as TIMPVNS07 says), a rollup whose type changes between two pages, 401, 403, 404, 429, 500, a hang, an empty 204; on the second group of a wide table the same.
- **H8 cuts at 25.** 25, 26, 27 people, links and mentions, one list of 5,000, four cut columns in each of 100 rows: cells plus notices equal the truth, and the same page read twice is equal.
- **H9 secrets.** The token as column name, option name, property id, title, workspace name, `next_cursor`, `request_id` and message; signed file addresses (`X-Amz-`, `expiry_time`) in files, icon, cover and in a rollup of files. In no cell, field, label, notice, code, log or audit row. Two columns whose names both become the cleaned text: names are JSON keys and the shared cleaning runs before parsing, so one of them is lost (a finding and a known limit); no value stands in another column. The same with the token in `\u` escapes: `cleanSecrets` of the connector cleans it (TIMPVNS07); the shared gate alone does not (TIMPV1-F2).
- **H10 lists.** One table from search, from its database and on two search pages; ids with and without hyphens; three data sources with equal or empty names; unreadable and odd parents; 1,250 tables each in its own database, and 3,000 (`too_many_tables`); 5,000 pages; a search that shifts; an empty 204 on page 2; a broken table beside good ones, an outage against a broken table (`tries`, `import_account`), a table that moves, `too_large` down to size 1. Each table once; questions and calls are bounded.
- **H11 size.** 100,000 names in `properties` of a table and of a row, 65 levels in a rollup, 100,000 options, numbers beyond 2^53, a 4 MB answer: `bad_answer` or `too_large`, with the work bounded (trap objects as in A8).
- **H12 refusals and time.** 400 with the code `rate_limited`, 406, 409, 414, 502, 503, 504, 529; `Retry-After` of `-5`, `1e9`, a date, 100 KB; 429 for ever ends as the runner says; 403 and 404 after page 1; a query that is slow in proportion to `page_size` goes on with fewer rows, one that is slow for one row ends; a 503 at every size ends as the runner says. At most 180 calls in any 60 s of the kit's clock for one read.
- **H13 people, dates, formulas.** `name: null`, a user without `person`, a group, a guest, 403 on users while rows are read; a zone name without offset, an end without a start, 30 February; a formula that changes its type from row to row.
- **H14 tenant and switch.** The feature off, the connection removed between two calls of one page, a connection of another tenant, two connections read in turn: no state is shared between them.

Known limits to name, if they still hold: the wait and the reason a 429 gives are readable by `readError` but dropped by the runner (run.ts, a finding for the orchestrator); two reads at once share one budget; lists have no pace of their own (`Paged` has no `waitMs`); **a row put into Notion's trash never shows up in a read of changes**: queries leave it out, so only a full read and a comparison of ids finds
it; changes of formulas, rollups and the other side of a relation move no time; two edits of one row within one minute, between two groups of a wide table, are not seen (the next read of changes repairs the row); a wide table whose ties come in another order per group is refused; a formula over more than 25 links counts 25; a relation to a table that is not shared shows only through a rollup; the list
of tables can be short; exactly 10,000 rows in one minute with later rows are refused; a list filled by a second call can be newer than its row (the next read of changes repairs it); a row restored from the trash is missed by reads of changes if restoring does not move `last_edited_time` (Notion does not say; the live check asks it); a row that takes the vendor longer than 3 s by itself never comes (the vendor allows a request 60 s); one partial row (`{object, id}`, no time) ends a table with `bad_answer`; a page of rows that lacks all of three or more columns asked for does too; a wrong empty first answer is an empty table; a currency changed during a read keeps the old code; at most three further calls a page, so cuts beyond them stay and are counted; a rollup of texts over 25 stays cut; tables of more than 500 fields or three groups lose columns with a notice; lists end at 200 search pages, ten pages of the page search and 2,500 ids, with a notice; KIMP20 to KIMP22 do not cover wide tables; a new form of cursor at the vendor stops reads; a token removed during a run ends `refused` (run.ts:206); a table that every pass of the search skips and nothing else names is missed; a table that only its database names, moved to another while the list is read, can be missing without a word; vendor cursors that take turns inside one minute repeat rows until the limit of 250,000 rows of the object.

## Done when

- describes `H1` to `H14` pass, and every test of packages/server/test/intake/sources and packages/server/test/connectors
- the report has `## Looked at` with one row `| H1 | what was tried | result |` each, `## Findings` with severity, repair and test, `Known limits:`, and the line `Open at high: 0`
- the figures of KIMP20 to KIMP22 are unchanged at 0; types, files outside the track, phases

## Out of scope

A live call; `\u` escapes in the shared gate; repairs in files of TIMPV1.
