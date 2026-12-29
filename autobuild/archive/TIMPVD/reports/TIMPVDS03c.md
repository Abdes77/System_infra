STATUS: DONE

# TIMPVDS03c: the source `monday`: rows that move, and boards too long for one cursor

New: `packages/server/src/intake/sources/monday-long.ts` (pure functions, 0 calls) and `packages/server/test/intake/sources/monday-long.test.ts` (62 tests). `monday.ts` uses them; its cursor has one new member, `course`, and `at` may be `null` (a first page is to be asked for, or nothing more).

For 03d: `newCourse(expected, now)`, `stepAfter(course, answer, limits?)` (`next`, `start` with `rowsKept`, `end` with `moved` and `notCompared`, `refused` with `calls`), `stepAfterDeath(course, limit)` (`null` for a board that is not long), `COURSE_LIMITS`. For pages of parents, give the parents as `rows` (so a page of parents without subitems counts as a call) and `limits.rows` as `Infinity`.

## Done when

Command for the describes: the gate's own from the plan (vitest on monday-long, monday, monday-cells, monday-connector, monday-fake with the JSON reporter and its node check). Exit 0; 502 of 502 passed, 0 skipped, 0 todo.

- `rows that move` (19): 2,000 made-up histories with fast-check, seed printed (`rows that move: seed ...`), 0.3 s: up to four rows created, deleted, edited, moved or regrouped between two pages of 5, whole and by groups, cursor for a place and for a row, and cursors that die. Two more tests search the same histories with one condition taken out (times, ids of the page before) and must find a loss without a notice. By hand through the runner: a move after page 1; one row to a group already read while another is added to a later one; nothing changed (no notice, whole and by groups); the very row a cursor stands for; `items_count` null, of the top rows, of all levels, smaller than a classic board.
- `long boards` (27): 1,200 rows in four groups, 125 calls; a wait of 61 minutes after page 1 and after page 2 of the third group: all rows, 126 and 127 calls, no notice. Group removed before it is asked for and while it is read; group added; another group's answer with rows and empty is `bad_answer`; two small budgets, only status 200; 150 pages without rows are not long; 10,100 and 49,600 rows are not long, 49,601 are.
- `begins anew` (7): multi-level board whose count names the top rows only, and a board whose size is halved after page 1; one death ends whole, repeated deaths end refused, never a third start; each by our clock and by the vendor's refusal.
- `refused beforehand` (5): 250,001 rows with groups, without and multi-level; 1,501 calls (1,500 is read); a group that dies twice: the notice, `too_large`, no further request.
- `cursor` (4): over 100 spoilt cursors, each `cursor_expired` with no request; the longest one stays under `SOURCE_LIMITS.cursorChars`, by hand and through the runner.
- Gate's `tsc` line for the test file: exit 0. Gate's checks of the catalogs and of files outside the track: exit 0.
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`: exit 0. `node tools/verify.mjs --only check`: "check ok", exit 0. After these only one comment in monday-long.test.ts changed; biome, the gate's tests and its `tsc` line ran again: exit 0.
- Also run: all of packages/server/test/intake and test/connectors, 3,192 of 3,192 passed. No full `pnpm verify` (the brief: the run of TIMPVDS04 covers it). No server started.

Faults planted one at a time, files restored after: 21 (ids of the page before, both times, ids over an empty page, deaths carried on, empty pages as calls, 250,000 rows, calls of a group, count and ids not emptied at a death, order of the groups, average of the pages, rows older than the read, group not compared, wait before a group, refused place, cap, group gone, dropped page handed on, time of each cursor, long though the count is small). 20 were red at once; the last stayed green, and a test that is red for it was added.

Two throwaway runs, deleted after: 300,000 histories, all held; the kit's 40 cases, 29 pass and 11 fail, the same numbers as in 03b, each naming the subitem object that 03d reads.

## Hardening rows

- 6 and 14: closed, tests above. 6 for pages of parents is 03d's.
- 16, 19: nothing new found; the size halved in the middle of a read is also tested in `begins anew`. Whether the vendor's cursor takes another limit stays open until the live check.

## Existing code (rule 14)

No search: the counting and the plan by groups are specific to this source. `fast-check` (installed) makes the histories, `zod` checks the cursor. No new dependency, nothing copied.

## Changed in earlier files

- monday.test.ts, three places. `PAGES` also names the document `page_group`. The cursors have the new member. "a small cap makes no request twice either": at 8 rows a page its board needs 194 calls, so by this step's rule it is read by groups; the fault now starts after page 2 and the limits are 100, 100, 8, 4, 2, 1. What it proves is unchanged.
- Connector, fake and monday-cells.ts: unchanged.

## Deviations

- Multi-level boards: "more rows older than `began` came than `expected`" is judged by `created_at` alone. Judged by the unchanged rows, edits could hide a lost top row.
- Known limit found here and written in the head of monday-long.ts: where `items_count` names the top rows only and at least as many top rows are lost as there are lower ones, the count looks like one of all levels. The loss is then told too small, or not at all where the two are equal.
- An answer that names a group nobody asked for is `bad_answer` too.
- A board with no groups, or with a group id the connector cannot send, is read as one.
- A vendor that gives one very short page with rows makes the average small, so a board can be called long, or refused, too early. That is the brief's rule as written.
- After a group is found gone, the connector gives no cost, so the next first page can meet a 429; the runner waits and goes on.
- The other choices are the `- TIMPVDS03c:` lines in docs/DECISIONS.md.
- `autobuild/state.json` was already modified when this step began; not touched.

## Skipped

None.
