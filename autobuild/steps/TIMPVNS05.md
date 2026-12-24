# TIMPVNS05 · The source `notion`; KIMP20 to KIMP22

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs all test files of the track with a passing test in every describe named under "Done when" and in every case of the kit, reads `.tmp/intake-sources/notion.json`, checks the types of your tests, and runs the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`.
Then the full verify **once, last, in the background, to its end** (20 to 70 minutes; wait at most ten minutes on one command), with nothing beside it. It also covers TIMPVNS02 and TIMPVNS04, which had none:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/notion.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/notion-verify-TIMPVNS05.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
cp .tmp/verify/vitest.json .tmp/notion-verify-TIMPVNS05.json
```

Write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. If only tests outside the track fail by time, run them alone, repeat the run once, name both runs; a second failure is reported (`STATUS: BLOCKED`), never repaired by a raised limit.

**Reviewer.** You did not see the work. Try to lose a row or to hand one on twice: tables of your own through `notion-window.ts` with odd minutes, sizes and limits, then through the source with rows trashed, made and edited between any two pages. Then a cell that is wrong without a count. No full run unless you change a
file of the first command above; else the step's tests and the phases.

## Outcome

Every table a person shared is listed and read whole, or the read stops with a code that says why. The kit proves it.

## Read

- autobuild/SPEC.md Q40.277 to Q40.281; autobuild/reports/TIMPVNS01.md to TIMPVNS04.md; docs/design/part-40-sources-review.md section 1
- packages/server/src/intake/sources/define.ts, answer.ts, run.ts lines 185 to 222 and 612 to 961, pipedrive.ts (`placeIn`, how a page is built), notion-cells.ts; connectors/types/notion.ts; fakes/notion.ts
- packages/server/test/intake/sources/kit.ts lines 60 to 284, further only the case that fails

## Owns

- packages/server/src/intake/sources/notion.ts and notion-window.ts (new); `import './notion.ts';` in index.ts there; `'notion',` in `KEYS` of packages/server/test/intake/sources/registry.test.ts
- packages/server/test/intake/sources/notion.test.ts and notion-window.test.ts (new); `- TIMPVNS05:` lines in docs/DECISIONS.md, one that says why `kind` is `sheet`
- repairs in notion-cells.ts, connectors/types/notion.ts and fakes/notion.ts, each with a test and a line in the report (`Cell changes:`, `Connector changes:`, `Fake changes:`); the fake never becomes kinder than the vendor

## Do not change

TIMPV1's files (kit, cases, runner, cells, define, pipedrive). A gap of the kit is closed by a test of this track. If a case cannot hold, stop at it and say so.

## Interfaces

`defineIntakeSource`: key `notion`, connectors `['notion']`, kind `sheet`, params none, pace `{ minIntervalMs: 350, pageSize: 100, maxCalls: 4, timeoutMs: 3_000 }` (about 3 queries a second on every plan). No `waitMs`: no header is visible; the pace keeps one read under the limit, and after a 429 or 529 the runner waits. No `pipelines`, no `files`.

**The window rule** (`notion-window.ts`, pure). A query is defined by its `created_from` (the minute `w`, or none). Our cursor holds `w`, `t`, the vendor's cursor `c`, and `held`. With `L` the minute (cut down) of the last row's `created_time`, `more` = `next` is there or `capped`:

1. No row: with `next` go on with it, all else kept (an empty page). `capped` without `next`: `refused` if `t` is set, else `bad_answer`. Neither: the end.
2. Not `more`: hand on all rows; the end.
3. Rows of a minute before `L` are there: hand on **only those**, count the rows of `L` as `held`; the next question is a **new query** with `w = L` and no vendor cursor. The rows of `L` come again there and are handed on then, once.
4. All rows are of the minute `L`, and either `t` is not set (first rows of this query) or `t = L`: with `next` hand on all and follow it, `t = L`. Without `next` (so `capped`): `refused`, since this minute holds more than one query can give.
5. All rows are of `L`, but `t` is an earlier minute: hand on none, new query with `w = L`.

No page is lost and none repeated, whatever is trashed or made meanwhile; the number 10,000 stands nowhere; the cursor needs no ids. One over-refusal is known: exactly 10,000 rows in one minute with later rows after them. Write the rule and this into the head of the file and a DECISIONS line. (The planner ran this rule on 200,000 made tables with changing sizes, rows trashed and made between pages: none lost, none twice, no wrong refusal; repeat it in `generated`.)

- `bad_answer`: a `created_time` that is no time, before `w`, before `t`, or before the row above it; `next` equal to the cursor just used; one id twice on a page. If a new query that had `held` rows shows none of the minute `w`, count `rows_gone` with `held` and go on.
- `size` may change between any two pages, down to 1. Our cursor is strict JSON of these members only, at most 4,000 characters; anything else is refused without a request, as in pipedrive.ts.

**`read`.** The columns are `q.fields`. `since`: `edited_from` = `since.at` cut down to the minute (the caller took off the five minutes), sent on every page of the read. An `object` that is no UUID and a field whose key is not ours or a good property id make no request.
- *Wide tables.* The property ids go into groups of at most 100 ids and 6,000 characters; at most three. Each group is a query of its own with **its own** vendor cursor in ours, the same bounds and size. Rows are joined by page id; if the groups' ids, `created_time`s, `next`-or-not or `capped` differ, the page is `unavailable` (read again).
- *Cut values.* With the calls left (4 less the groups), gaps are filled by `import_values`: sure ones first, then by row, then by column; a list is followed only while calls are left. A list not read to its end leaves the gap. `400`, `403`, `404` or an odd answer for one cell leaves the gap; `signed_out`, `rate_limited`, `unavailable` refuse the page.
- *Missing columns.* Asked for and absent in every row of a page with rows: `column_missing` {column, count of rows}. If only the title came though more was asked: `bad_answer`.
- Deleted ids go to `deleted`, `not_a_row` is counted. `changedAt` is `last_edited_time`.
- *Empty 204.* On the first question of a read: no rows, the end. With a cursor of ours, or in one group only: `bad_answer`. The same for the lists below.
- *Codes.* 400 on a request with a vendor cursor is `cursor_expired`; without one `refused` (never `cursor_expired`: the same fields would meet it again for ever). 409 is `unavailable`. The rest as the connector says.

**`objects`**, in three phases with one cursor. (1) Search `data_source`, 100 a page: collect the distinct ids of parent databases and of the data sources found, 16 bytes each as base64url, together at most 2,500 (`too_many_tables` {count} beyond). (2) `import_database`, up to four a question: give each of its `data_sources` once and
drop it from those found. (3) Data sources still left (parent 403, 404 or no database; `table_parent_hidden` {count}) one by one with `import_data_source`; 403 or 404 there: left out and counted (`table_not_readable`). Last, search `page`, at most ten pages: pages whose parent is no data source are counted, `pages_outside` {count}, and `pages_not_all_counted` {count: 1}
when there was more. `key` the data source's UUID in one form, `label` its name, with the database's title in front when that has several or the name is empty, `idField` `page!id`, `count: null`, `changes: 'since'`. Every id from an answer is a UUID as a whole or `bad_answer`, before it forms a request.

**`fields(A)`**: `import_data_source`; page 1 all but relations, then relations, up to three different targets a question looked up: readable gives `refersTo`, 403 or 404 none and `relation_not_shared` {object, count}. A rollup whose `relation_property_id` is not among the properties: `relation_hidden` {object, count}; this is all that shows a column Notion left out.
**`users`**: bots left out (`bots_left_out`), a null name is an empty text, `active: true`, `role: null`; 403 is `not_allowed`, and rows are still read. **`account`**: `import_account`.

## Done when

- `source cases: notion` passes every case of cases.ts and cases-extra.ts; the figures: rows, pages, requests, planted above 0, missing, repeated, badRequests, badBuilds, found 0
- notion.test.ts, describes `objects`, `fields`, `users`, `windows`, `changes`, `wide tables`, `cut values`, `missing columns`, `empty answers`, `refusals`; notion-window.test.ts, describes `rule` (each number above) and `generated`: at least 2,000 made tables with random minutes, sizes that change, limits, rows trashed or made between pages: every row that was
  there all the time comes exactly once or the read ends `refused`; a refusal only if one minute holds the limit or more. Outermost describes: the name, or the name, a space and more
- `windows`: exactly the limit in the last minute is complete, one more is `refused`; stop between windows with the state through JSON; the end tables of TIMPVNS03 each through a read; the number of requests is bounded
- `changes`: the bodies of a read over three windows differ only in cursor, size and `created_from`; `since` at :00, :30, :59
- `wide tables`: 60, 200, 300 and 500 properties; a row trashed, made and edited between two groups never gives half a row
- `isPropertyId` of the connector and of notion-cells.ts agree on a table of ids
- types, phases, files outside the track, last the full run

## Out of scope

Page texts, comments, files' bytes, storing, a sign-in; the attacks of TIMPVNS06.
