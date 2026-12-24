# TIMPVNS06 · Harden

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate wants a passing test in each describe `H1` to `H14`, all tests of both test folders, the figures, the report's table, the types, the files outside the track and the phases, run as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`. Then the full verify **once, last, in the background, to its end** (20 to 70 minutes; wait at most ten minutes on one command), with nothing beside it:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/notion.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/notion-verify-TIMPVNS06.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
cp .tmp/verify/vitest.json .tmp/notion-verify-TIMPVNS06.json
```

Write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. If only tests outside the track fail by time, run them alone, repeat the run once, name both runs; a second failure is reported (`STATUS: BLOCKED`), never repaired by a raised limit.

**Reviewer.** Independent: you saw neither the code being written nor these attacks. Read connector and source as someone with a Notion account who wants another host, another path, another tenant's data, an endless read, a leaked token, or a table that is short without a word. Write your own attacks first, then compare with H1 to H14. A change to the connector asks for a new full run.

## Outcome

Fourteen groups of attacks were tried by tests that stay. What broke is repaired, what remains is named as a known limit.

## Read

- all files of the track; autobuild/reports/TIMPVNS01.md to TIMPVNS05.md with their reviews; packages/server/test/intake/sources/harden.test.ts (A1 to A8: the pattern); docs/THREAT_MODEL.md, the part on connectors
- kit.ts leaves untried: cursors of `objects`, `fields`, `users`; hostile ids in `objects` and `fields`; a column renamed or deleted; the token in **keys** (Notion's column names are keys); a refusal or fault on the second call of a page

## Owns

- packages/server/test/intake/sources/notion-harden.test.ts (new)
- repairs in connectors/types/notion.ts, intake/sources/notion.ts, notion-window.ts, notion-cells.ts, fakes/notion.ts and their tests, each with a test here; `- TIMPVNS06:` lines in docs/DECISIONS.md

## Do not change

The kit, cases, runner, `call.ts`, egress, other sources. A hole there is a finding for the orchestrator with file and line.

## Interfaces

Each group is one outermost describe, `H1 …` and so on. Assert codes, handed requests and the ids that came, not only that something failed.

- **H1 windows at real size.** The default rule with a limit of 10,000: 3,000, 9,999 and 10,000 rows in one minute at the start, middle and end; 10,001 is `refused`. The longest cursor of ours; the 250,000 rows of an object are not used up by held rows.
- **H2 the end.** Contradicting ends of the page call at every page of a read: only `has_more: false` with a complete status ends it. `incomplete` on every page of a capped result, and only on the last.
- **H3 rows that move.** Trash the row behind a cursor, with a vendor that answers 400 and one that goes on quietly; make rows in the minute being read; edit rows; two reads of changes one after the other with edits between: together nothing is missing.
- **H4 columns that change** between two pages: renamed, two names swapped, retyped, deleted (400, and just absent), deleted and made again under the old name, a related table no longer shared. No value in a wrong column, no endless repeat: two reads in a row end.
- **H5 hostile ids.** `../users`, `%2e%2e`, a foreign address, `{{secret:token}}`, a UUID with a line break or `/query` behind it, as data source, database, parent, page, relation and property ids, through `objects`, `fields`, `users` and `read`. No request is formed by them; one odd column costs one column.
- **H6 values that go into the next request.** `next_cursor` and `created_time` as an object, a list, a placeholder, `[secret]`, 100,000 characters, a time with a tail, years ahead; our own cursor with each member replaced, also those of `objects`, `fields` and `users`, and a cursor of one table used for another. Generated bodies stay within the exact shape.
- **H7 the second call of a page.** On property values: foreign `next_url`, repeated cursor, items of another property, 401, 403, 404, 429, 500, a hang, an empty 204; on the second group of a wide table the same.
- **H8 cuts at 25.** 25, 26, 27 people, links and mentions, one list of 5,000, four cut columns in each of 100 rows: cells plus notices equal the truth, and the same page read twice is equal.
- **H9 secrets.** The token as column name, option name, property id, title, workspace name, `next_cursor`, `request_id` and message; signed file addresses (`X-Amz-`, `expiry_time`) in files, icon, cover and in a rollup of files. In no cell, field, label, notice, code, log or audit row. Two columns whose names both become the cleaned text both stay. (`\u` escapes: the known limit TIMPV1-F2, check only that it is unchanged.)
- **H10 lists.** One table from search, from its database and on two search pages; ids with and without hyphens; three data sources with equal or empty names; unreadable and odd parents; 3,000 tables (`too_many_tables`); 5,000 pages; a search that shifts; an empty 204 on page 2. Each table once; questions and calls are bounded.
- **H11 size.** 100,000 names in `properties` of a table and of a row, 65 levels in a rollup, 100,000 options, numbers beyond 2^53, a 4 MB answer: `bad_answer` or `too_large`, with the work bounded (trap objects as in A8).
- **H12 refusals and time.** 400 with the code `rate_limited`, 406, 409, 414, 502, 503, 504, 529; `Retry-After` of `-5`, `1e9`, a date, 100 KB; 429 for ever ends as the runner says; 403 and 404 after page 1; a query that is slow in proportion to `page_size` goes on with fewer rows, one that is slow for one row ends. At most 180 calls in any 60 s of the kit's clock for one read.
- **H13 people, dates, formulas.** `name: null`, a user without `person`, a group, a guest, 403 on users while rows are read; a zone name without offset, an end without a start, 30 February; a formula that changes its type from row to row.
- **H14 tenant and switch.** The feature off, the connection removed between two calls of one page, a connection of another tenant, two connections read in turn: no state is shared between them.

Known limits to name, if they still hold: `Retry-After` and `public_api_request_blocked` are not visible; two reads at once share one budget; lists have no pace of their own (`Paged` has no `waitMs`); a formula over more than 25 links counts 25; a relation to a table that is not shared shows only through a rollup; changes of formulas, rollups and the other side of a relation move no time; exactly 10,000 rows in one
minute with later rows are refused; a 503 of a slow query is waited for at the same size.

## Done when

- describes `H1` to `H14` pass, and every test of packages/server/test/intake/sources and packages/server/test/connectors
- the report has `## Looked at` with one row `| H1 | what was tried | result |` each, `## Findings` with severity, repair and test, `Known limits:`, and the line `Open at high: 0`
- KIMP20 to KIMP22 are unchanged at 0; types, phases, files outside the track, last the full run

## Out of scope

A live call; the token in `\u` escapes; repairs in files of TIMPV1.
