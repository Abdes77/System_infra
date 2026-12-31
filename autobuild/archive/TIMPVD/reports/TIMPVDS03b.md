STATUS: DONE

# TIMPVDS03b: the source `monday`: boards, users, and a board read by its cursor

New: `packages/server/src/intake/sources/monday.ts`, `packages/server/test/intake/sources/monday.test.ts` (145 tests). One added line each in `intake/sources/index.ts` and in `KEYS` of `registry.test.ts`.

Exports for 03c and 03d: `placeIn(object, cursor)` and `cursorOf(place)` (the one reader and writer of the cursor of `read`, type `Place`: `object`, `at`, `from` in ms, `cap`, `types`), `callsFor(rows, cap)`, `waitBefore(answer, asked, next)` (`next`: rows the next request asks for, 0 when there is none). In monday-cells.ts: `savedTypes(fields, columns)`, `childBoardsIn(settings)`, `isObject`.

## Done when

Command for the describes: the gate's own from the plan (vitest on monday, registry, monday-cells, monday-connector and monday-fake with the JSON reporter and its node check). Exit 0; 436 of 436 passed, 0 skipped, 0 todo. Tests of monday.test.ts by top describe:

- `gone` (20): removed, archived, hidden between two pages; every null and absence of row 3 on both pages; forged keys (unseen, document, custom object, archived, board of subitems, `0`, `007`, `12e3` and more): the code, no row, never `done`.
- `refusals` (22): 18 codes inside a 200, plain, beside data and in the older form, on both pages; day (`quota_spent`) against minute (waits, then done); row 29: both answers give `signed_out` through `askSource(open, 'account')`.
- `cursors` (12): every pair of all 12 objects of the fake `cursor_expired` with no request; the same after 61 minutes, and counted from the first request; a swapped `board.id` on page 1 and 2 `bad_answer`; two boards, 1,001 and 3,000 rows, one row too many.
- `lists that move` (12): boards and users with one removed, added at the front, reordered after page 1.
- `columns that change` (10): removed, archived, another type, before and after page 1; an added one ends `done`.
- `sizes` (23): `too_large` on page 1 and page 3, no request twice but at one row; caps 159 and 333 with refusals sent as 200 and as 429, no refusal met; 4,000 points a row of 1,000,000: only status 200, the first page carries the wait; no header: cap 199; cost 0, none or unreadable: 500.
- `objects` (13): all kinds of row 12, `boards_left_out`, `calls_needed`, 3,000 boards in 33 requests, smaller pages after `too_large`; an answer without `before` or `parent` is `bad_answer`.
- `reading` (27): the large board asks for 100, 500, 500, 500, 500; every row and cell of each board object. `changes` (2), `account` (2), `users` (2): pass.
- Both registry lists have one added line (the gate's two numstat checks: exit 0).
- Gate's `tsc` line for the test file: exit 0.
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`: exit 0. `node tools/verify.mjs --only check`: "check ok", exit 0.
- Also run: all of packages/server/test/intake and test/connectors, 3,125 of 3,125 passed. No full `pnpm verify` (the brief: the run of TIMPVDS04 covers it). No server started.

Faults planted one at a time, the file restored after: 15 (row's board id, `before`, digest of types, 60 minutes, wait, cap, fixed 100, board type, object in the cursor, row count, cursor just used, hierarchy, 5,000,000, page worked out anew, empty body later). 14 turned tests red at once. "Cursor just used" stayed green because the runner compares our whole cursor too; a test that asks the source directly was added and is red for it.

A throwaway run of the kit's 40 cases (deleted after): 29 pass, 11 fail, each naming the subitem object `7100000002.7100000003`, which 03d reads. With the subitem objects hidden, 40 of 40 pass.

## Hardening rows

- 3, 4, 5, 12, 13, 28, 29: closed, tests above. Row 4 "a cursor of one group with another" has no groups yet (03c). Row 13 "on a child board" needs the reading of 03d.
- 15, 16, 18, 19: the source's part is tested (`refusals`, `sizes`, `objects`). 17: the vendor's cursor is kept as text of any characters; its lengths and odd characters are tested in monday-connector.test.ts, not again here.

## Existing code (rule 14)

No search: the step is specific to the platform. `zod`, `node:crypto` and `cells.ts` are used; no new dependency, nothing copied.

## Repairs outside "Owns"

- monday-cells.ts: `savedTypes` and `childBoardsIn` added, `isObject` exported, the reading of `boardIds` moved into one function without a change in what it gives. Connector and fake: unchanged.

## Deviations

- The cursor has a fifth member, `types`: a digest of the vendor's types of the saved columns. A saved field holds our type only, so text made into an hour between two pages could not be seen otherwise. A change between two such types after `fields` and before page 1 is not seen; the whole read then has the new type.
- `objects` gives `settings_unreadable` for a classic board whose subitems column does not name its board; the table of 03a has the code for `fields` only.
- `read` of a subitem object answers `refused` without a call until 03d.
- The other choices are the `- TIMPVDS03b:` lines in docs/DECISIONS.md.
- `autobuild/state.json` was already modified when this step began; not touched.

## Skipped

None.
