STATUS: DONE

TIMPVNS07. The source `notion` is registered (`packages/server/src/intake/sources/notion.ts`, kind `sheet`). `read` is new; `objects`, `fields`, `users` and `account` are those of notion-lists.ts. Nothing was tried against Notion itself; `intake.notion` stays off.

Verify: exit 0 in 3367 s

One full run (`node autobuild/steps/gate.mjs full TIMPVNS07`, begun 05:41 UTC on 25 December): 97,553 passed, 0 failed, 63 skipped, of 97,616. The files gate.mjs notes had the same hashes after it as before it.

Changed after the full run, by the reviewer (both in no list of shared files; the step's tests and the phases were run again): `packages/server/src/intake/sources/notion.ts` and `packages/server/test/intake/sources/notion.test.ts`. What and why: autobuild/reports/TIMPVNS07.review.md.

## Done when

The first six commands of this step in `autobuild/plan.json` were run once more after the full run, as written: each exit 0. The track's eight test files: 754 of 754 passed, none skipped.

- **`source cases: notion`** with `fullNotionFake`: all 40 cases pass. `.tmp/intake-sources/notion.json`: rows 506, pages 15, stops 15, requests 1,113, planted 1; missing, repeated, badRequests, badBuilds, found 0. Three cases had nothing to look at, since Notion has no marks and no parameters (`mark`, `expired-mark`, `hostile-param`); `deleted` and `row-deleted` found no such list either.
- **`hostile-param`**, timed first: 2.3 to 2.6 s of its 5 s, 2.6 s in the full run. See "Connector changes" for why that needed work.
- **notion.test.ts**: `windows` 55 tests, `changes` 5, `wide tables` 31, `cut values` 35, `missing columns` 6, `empty answers` 3, `refusals` 18. The slowest `it` outside the kit took 848 ms (run beside the other seven files).
- **`windows`**: stops with the state through JSON over the runner; the table `ENDS`, each entry through a read; short pages (one `has_more: false` ends a read); bounded requests; a row trashed, made or edited after each of the first 24 pages, for four rows and two sizes.
- **`changes`**: the bodies over several windows differ in cursor, size and `created_from` only; `since` at :00, :30 and :59.
- **`wide tables`**: 100, 101, 200, 300 and 500 properties (of 500 the list of columns keeps 300 and says so); 300 still rows with the second group giving 60 % of a page and at most 20; a row without an id in either group; three cursors of 2,048 characters, stopped and resumed; a row trashed, made or edited before each of the first 24 calls; ties in another order end `refused` within 10 questions.
- **`cut values`**, **`missing columns`**, **`empty answers`**, **`refusals`**: every item of the brief has its test, the 503s with 2 % and 5 % of the queries of 4,000 rows among them.
- **Type check of the test, line in index.ts, files outside the track**: exit 0. **Phases** (typecheck with lint; check): exit 0, run before the full run and after the last change.

**Beyond the brief.** A random test in a temporary copy, since removed: about 12,600 made-up tables (one or two groups, short pages, small query limits, 503s, failing values, rows trashed, made and edited before any call). No row that was left alone was lost, none came twice, none was put together of two states, and the count of `values_cut` equalled the cells that were cut. Its edits always moved the minute. Twenty single breaks were made in notion.ts one at a time: five were not noticed at first, tests were added, and all twenty are noticed now. notion.ts was compared with its copy afterwards and is unchanged.

## Repairs

**Cell changes** (notion-cells.ts, tests in notion-cells.test.ts)
- A `unique_id` whose `number` is absent or no safe integer is empty and counted `value_not_read`; it no longer throws. The test that wanted the throw was turned round, as the brief says.
- `Gap` has `shown`, and `fill` leaves a gap when fewer items come than were shown, or, for a sure one, no more. For a rollup the values in the items are counted as those in the entries are.
- Seven checks of `fill` in five existing tests gave fewer items than the row showed, which is now a gap by itself. They got enough items, so they still test what they name.
- New `isFieldKey`; `timeOf` is exported. The order for `groupsOf` was right already (test in `wide tables`).

**Window changes** (notion-window.ts): `minuteOf` is exported, nothing else.

**List changes** (notion-lists.ts): `CURSOR` of the connector in place of its copy; `codeOf` and `vendorCursor` are exported. The test of a result that is no object now goes through both files.

**Connector changes** (connectors/types/notion.ts, tests in notion-connector.test.ts)
- `cleanSecrets`; its test fails without the line (tried). `CURSOR` exported. Odd results of `import_search` are handed on, of `import_page` still `bad_answer`. The head points to docs/HUMAN_TODO.md (TIMPVN-1) and `autobuild/archive/TIMPVN/`; that TIMPVN-1 line does not exist yet.
- Not in the brief: `import_page` hands on only what the source reads of a row (no styles, icons, authors, names or addresses of people) and refuses more than 100 results. With `cleanSecrets`, `callConnector` searches every text of an output by itself: `too-many-rows` took 4.9 s of its 5 s and `hostile-param` 3.2 s. They now take about 0.3 s and 2.6 s.

**Id changes**, **fake changes**: none.

Deviations:
- `differ` also starts anew when groups agreed on their first rows only and something was handed on: the place has moved then. The brief names only a page that agrees.
- After a third failed try `tries` stays 2 until a page on which a value came and none was missing. By the letter ("until a value comes") a column that never answers would make each page wait beside one that does.
- "Three or more columns" counts properties, not our fields (a date is one, though it makes two fields).
- In the wide table of the fake, whose first rows can be read, `refused` comes within ten questions at the place where it stops, counted from there.

Known limits:
- A row edited between two groups of columns within the minute of its last edit can hold values of both states: the vendor cuts `last_edited_time` to the minute, so nothing shows it (docs/DECISIONS.md).
- For chain F (shared, protected code): `callConnector` cleans its output with `cleanJson`, text by text (call.ts:662), about 14 microseconds each. By that figure a page of 100 rows with 300 number columns costs some seconds of the one thread. `cleanData` in the same file searches all texts at once.

Searched for existing code (rule 14): nothing, since this step is platform-specific code over the track's own parts. No dependency was added.

Skipped: nothing of this step. The live check against Notion belongs to TIMPVNS10 and waits for TIMPVN-1.
