# TIMPVNS07 · The source `notion`; KIMP20 to KIMP22

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs all test files of the track with a passing test in every describe named under "Done when" and in every case of the kit, reads `.tmp/intake-sources/notion.json`, checks the types of your test, and runs the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`.
Then the full verify **once, last, in the background, with nothing beside it**: `node autobuild/steps/gate.mjs full TIMPVNS07 > .tmp/full.txt 2>&1`, 20 to 70 minutes; wait at most ten minutes on one command. Put the line `Verify: exit 0 in <s> s` it prints into your report unchanged, as a line of its own (of the last run, if there were two); name there each file changed after it, by its full path. It also covers
TIMPVNS02, TIMPVNS02b, TIMPVNS04 to TIMPVNS06 and TIMPVNS06b, which had none. If only tests outside the track fail by time, run them alone, repeat the run once, name both runs; a second failure is reported (`STATUS: BLOCKED`), never repaired by a raised limit.

**Reviewer.** You did not see the work. Try to lose a row or to hand one on twice through the source, with rows trashed, made and edited between any two pages and any two groups. Then look for a cell that is wrong without a count, and for a list that is short without a word. A change of yours to a file that gate.mjs lists as shared asks
for the full run again; any other, a test file or the fake too, needs only the step's tests and the phases, and **its full path in the step's report** as changed after the run, else the proof fails.

## Outcome

Every table a person shared is listed and read whole, or the read stops with a code that says why. The kit proves it.

## Read

- autobuild/SPEC.md Q40.277 to Q40.281; autobuild/reports/TIMPVNS01.md, headings "Notion facts", "Not stated"; docs/design/part-40-sources-review.md section 1
- packages/server/src/intake/sources/define.ts, answer.ts, run.ts lines 185 to 222 and 612 to 961, pipedrive.ts (`placeIn`, how a page is built), notion-cells.ts, notion-window.ts, notion-ids.ts, notion-lists.ts; connectors/types/notion.ts; the exports, options and `listNotices` of fakes/notion.ts
- packages/server/test/intake/sources/kit.ts lines 60 to 284, further only the case that fails

## Owns

- packages/server/src/intake/sources/notion.ts (new); `import './notion.ts';` in index.ts there; `'notion',` in `KEYS` of packages/server/test/intake/sources/registry.test.ts
- packages/server/test/intake/sources/notion.test.ts (new); `- TIMPVNS07:` lines in docs/DECISIONS.md: why `kind` is `sheet`; when `waitMs` is returned, and why no other time (below)
- repairs in notion-cells.ts, notion-window.ts, notion-ids.ts, notion-lists.ts, connectors/types/notion.ts and fakes/notion.ts, each with a test and a line in the report (`Cell changes:` and so on); the fake never becomes kinder than the vendor
- one repair is due in connectors/types/notion.ts, before the full run: `cleanSecrets: (values) => [values.token ?? '']` in `defineConnector` (registry.ts:141). Without it a token the vendor gives back with a JSON escape (`ntn\u005f…`) passes the gate's cleaning and stands in rows and cursors. Test in notion-connector.test.ts beside the planted token: a raw body with the token so written in a row, a member name and `next_cursor`; it fails without the line. In the same file the head's pointers to autobuild/steps and autobuild/reports become docs/HUMAN_TODO.md (TIMPVN-1) and `autobuild/archive/TIMPVN/`, where they move at the end

## Do not change

TIMPV1's files (kit, cases, runner, cells, define, pipedrive). A gap of the kit is closed by a test of this track. If a case cannot hold, stop at it and say so.

## Interfaces

`defineIntakeSource`: key `notion`, connectors `['notion']`, kind `sheet`, params none, pace `{ minIntervalMs: 350, pageSize: 100, maxCalls: 4, timeoutMs: 3_000 }` (about 3 queries a second on every plan). `waitMs` only in the two places named below (a 503, a value that cannot be had), 30,000 each, with no rows and the same place: a refusal would make the runner forget what was learnt. Else none: Notion says nothing of what is left before the limit is hit, and the runner drops what a refusal says; the pace keeps one read under 180 calls in 60 s,
and after a 429 or 529 the runner waits. No `pipelines`, no `files`.

**`read`.** The columns are `q.fields`. Each question asks one page, gives it to `step` of notion-window.ts and hands on the first `hand` results; **rows held back give no cells, no notices and cost no further call**. `gone` above 0 is the notice `rows_gone`. An `object` that is no UUID and a field whose key is not ours or a good property id make no request. No usable property id in `q.fields`: `refused` without a request, never an empty finished table.
- *Our cursor* is strict JSON: the members of `Place`, with one vendor cursor per group, and `most`, `good`, `tries` and `differ` below; `c` may stand without `t` (rule 1 of notion-window.ts), `t` never without `c`, and there are as many vendor cursors as groups; at most **8,000 characters** (three vendor cursors of 2,048 fit). Anything else is `cursor_expired` without a request, as `placeIn` of pipedrive.ts does. A `next` equal to the cursor just used, and one id twice on a page, are `bad_answer`.
- *Changes.* `edited_from` = `since.at` cut down to the minute (the caller took off the five minutes), sent on every page of the read.
- *Wide tables.* The property ids go into the groups of `groupsOf`, **asked with the ids in the final order of the fields, here and in `fieldsOf`** (it is first-fit: another order leaves over other ids; repair notion-cells.ts if it asks otherwise). Ids it leaves over in `read`: `refused` without a request. Each group is a query of its own with **its own** vendor cursor, the same bounds and size; rows are joined by page id. **First each group's results are checked by themselves** (a `created_time`; for a page also an id that is not empty after `cleanText` and a `last_edited_time`; a result of another kind without an id is compared by its place): what is wrong there is `bad_answer`, never `differ`. Then the pages must agree in ids, order, `created_time`, **`last_edited_time`**, `next`-or-not and `capped`. If they do not (a row changed between two calls, or ties come in another order for other
  properties, which no page of the vendor excludes), hand on nothing and give the same place again with `differ` one higher; at 10 the read ends `refused`. So it never waits a day for pages that can never agree. A page that agrees sets `differ` back to 0.
- *A 503* on the first query of a page: ask once more in the same question with half the size, at least 1 (the vendor's advice; the status is in the outcome); at size 1 there is no second try. If that works, the other groups use the same size, and the cursor keeps it as `most`: later pages ask for no more, and can halve it again; after ten good pages in a row (`good`) it doubles, up to the size asked. If it fails too, or a later group gets the 503: above size 1 hand on nothing and give the same place with `waitMs` and `most` = half the size asked last, at least 1; at size 1 `unavailable`, and the runner waits.
- *Cut values.* With the calls left (4 less those made), gaps are filled by `import_values`: sure ones first, then by row, then by column; a list is followed only while calls are left. A list not read to its end leaves the gap, and so does one that ends with fewer items than the row itself showed (repair notion-cells.ts: `Gap` gets `shown`, the entries the row held), and an answer with `empty: true`, `capped: true` or an `item` that is not null (the connector gives these as good answers, with no or not all `rows`). **For a rollup the items are its values only when the answer's `rollup` is `array`**: `incomplete`, `unsupported`, `number`, `date` or an unknown one leaves the gap, since the items are then links or raw values. `signed_out`, `connection_off` and `rate_limited` refuse the page. `unavailable` (a 409 counts as that): hand on nothing, the same place with `tries` one higher and `waitMs`; at the third the gap stays, so that one value never stops a table; a page handed on sets `tries` to 0. **Every other code leaves the gap**, `bad_answer`, `too_large` and a 400 among them, the 400 with a cursor too. A row whose id is no UUID keeps its gaps.
- *Missing columns.* Asked for and not in a row that is handed on: `column_missing` {column, count of the rows that lack it}, also when other rows have it, and when only the title is left of two columns. The title is the value of type `title`, never the id `title`; a property nobody asked for does not count as one that came. Only when **three or more** columns were asked for besides the title and none came in any row: `bad_answer`, since then the vendor did not understand the question.
- Results of kind `deleted` go to `deleted`, of kind `other` are counted `not_a_row`. `changedAt` is `last_edited_time`. **Every notice of a page of rows gets `object`**, the table's key. The runner refuses a page with more than 1,000 notices: with more, those of the codes with most columns are summed without `column`, so that every count stays.
- *Empty 204.* On the first question of a read: no rows, the end. With a cursor of ours, or in one group only: `bad_answer`.
- *Codes*, for `import_page`: 400 on a request with a vendor cursor is `cursor_expired`; without one `refused` (never `cursor_expired`: the same fields would meet it again for ever). 409 is `unavailable`. The rest as the connector says.

**`objects`, `fields`, `users`, `account`** come from notion-lists.ts (TIMPVNS06b).

## Done when

- `source cases: notion`, run with `fullNotionFake` of fakes/notion.ts, passes every case of cases.ts and cases-extra.ts; the figures: rows, pages, requests, planted above 0, missing, repeated, badRequests, badBuilds, found 0
- notion.test.ts, describes `windows`, `changes`, `wide tables`, `cut values`, `missing columns`, `empty answers`, `refusals`, each outermost: the name, or the name, a space and more; each `it` under one second alone
- `windows`: a stop between windows with the state through JSON; the end tables of TIMPVNS03 (`ENDS` in notion-connector.test.ts, not exported) each through a read; a bounded number of requests. `changes`: the bodies of a read over three windows differ only in cursor, size and `created_from`; `since` at :00, :30, :59
- `wide tables` (with the fake's wide table, which exists by option only: the kit does not run it): a row without an id in the first and in the second group is `bad_answer` at once; 100, 101, 200, 300 and 500 properties; three groups with vendor cursors of 2,048 characters, stopped and resumed through JSON; a row trashed, made and edited (its minute moved) between two groups never gives half a row; with ties in another order per group the read ends `refused` within 10 questions
- 503 (in `refusals`): a table that gives it above 30 rows, in the first group and only in the second, is read whole; one 503 at size 1; 2 % and 5 % of the queries of 4,000 rows; the size grows again
- `windows`, with short pages of the fake (fewer rows than asked, and none, with a cursor): every row comes, and only `has_more: false` ends a read
- `cut values`: one value that always answers 504, and a 400 on page 2 of a list, each cost one gap, not the table; 25 shown and an empty list back leaves the gap; each `rollup` type once (the fake takes the type from the row's own value, so the test edits the answer), only `array` fills; each code once, on the second call; `missing columns`: a synced table with its own title id; a column missing in some rows only; 290 columns with four kinds of notice each: the page is taken, the sums are right. `refusals`: 503 at 100 rows and not at 50 is read whole, and the size stays for the next ten pages
- type check, files outside the track, phases; last the full run

## Out of scope

Page texts, comments, files' bytes, storing, a sign-in; the attacks of TIMPVNS08.
