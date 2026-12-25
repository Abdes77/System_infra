STATUS: DONE

TIMPVNS08. `packages/server/test/intake/sources/notion-harden.test.ts` holds the fourteen groups of attacks (129 tests). Five weaknesses were found in the track's own files, and each is repaired with a test. Nothing was tried against Notion itself; `intake.notion` stays off.

## Done when

The commands of this step in `autobuild/plan.json` were run as written after the last change, each exit 0, except the one that reads this report: its wanted lines were checked before the report was written.

- **H1 to H14 pass**: `vitest run notion-harden.test.ts` with the JSON reporter: 129 passed, 0 failed, 0 skipped. By group: H1 4, H2 16, H3 3, H4 15, H5 5, H6 7, H7 23, H8 6, H9 6, H10 10, H11 10, H12 16, H13 4, H14 4. The slowest took about 0.9 s, within a run of the whole file.
- **Every test of the two folders**: `pnpm test packages/server/test/intake/sources packages/server/test/connectors`: exit 0 in 92 s. The run before the last change to the tests counted 39 files and 2,273 tests, all passed.
- **KIMP20 to KIMP22**: `.tmp/intake-sources/notion.json`: rows 506, pages 15, stops 15, requests 1,113, planted 1; missing, repeated, badRequests, badBuilds and found 0.
- **Types** of the new test (`tsc --noEmit -p .tmp/notion-ts-TIMPVNS08.json`): exit 0. **Files outside the track**: none. **Phases** (typecheck with lint; check): exit 0.
- The full `pnpm verify` was not run, as the brief says.

Each repair was undone in turn: every time at least one test of notion-harden.test.ts failed.

## Looked at

The tests cited are of TIMPVNS03 to TIMPVNS07 and were not repeated. "New" is in notion-harden.test.ts.

| Group | What was tried | Result |
|---|---|---|
| H1 | New: 3,000 rows of one minute between others, through the runner with a limit of 10,000; rows held back against the row limit; three minutes of 9,999 rows in a row; the longest cursor and one character more. Cited: notion-window.test.ts `real size` and `generated`; notion.test.ts `refuses a minute with more rows than one query gives` | holds: each row once, held rows do not count, the longest cursor is taken |
| H2 | New: 14 ends (contradicting, odd or half) at every page of a read; a capped query that says so on every page or on the last only. Cited: notion-connector.test.ts `every way a list can end`; the table `ENDS` in notion.test.ts | holds: only `has_more: false` with a complete status or none ends a read |
| H3 | New: the row behind a cursor trashed with the vendor answering 400; trash, make and edit at random in the minute being read (25 seeds); two reads of changes with edits during and between them (20 seeds). Cited: notion.test.ts `windows`, trashed, made and edited | holds: `cursor_expired`, then whole; no untouched row lost |
| H4 | New: seven changes of columns, at three pages, with a deleted column refused or left out, two reads after each other and one anew; the only column beside the name deleted. Cited: notion.test.ts `a column deleted during the read`; notion-cells.test.ts `finds values by id when names are swapped` | holds: no value in a wrong column, every empty cell counted, every read ends |
| H5 | New: 13 hostile ids as column, relation target, table, database, parent, person, page, link and property; ids written in three ways. Cited: notion-connector.test.ts `refuses` and `isPropertyId takes what the vendor's encoder can make` | requests hold; finding 3 repaired |
| H6 | New: odd and hostile next cursors and times of creation; each member of our cursor replaced; cursors swapped between the four questions and between tables; 6,000 generated inputs. Cited: notion.test.ts `takes no cursor but its own`; notion-lists.test.ts `cursors` | holds: every body in the exact shape; a cursor of another table is a known limit |
| H7 | New: 23 answers to the second page of values and to the second group of a wide table. Cited: notion.test.ts `cut values` (504, 400 on page 2) and `refusals` | holds: gap counted, or nothing of the page handed on |
| H8 | New: 25, 26 and 27 of each kind; four cut columns in 100 rows; counts at random, read twice; one list of 5,000. Cited: notion-cells.test.ts `gaps`; notion.test.ts `fills the sure cuts first` | holds: 397 of 400 cuts counted after three were filled; two reads are equal |
| H9 | New: the token in every place of every answer, as it is and with a JSON escape, as next cursor and in refusals, against pages, lists, codes, log, call records and audit; signed addresses; two names cleaned to the same text; the token in two pieces. Cited: notion-connector.test.ts `secrets`; notion-cells.test.ts `files` | not leaked, but for finding 6; finding 4 repaired; two known limits pinned |
| H10 | New: one table from two search pages and its database in three ways of writing; equal, empty and odd names; odd parents; 3,000 tables; 5,000 pages; a search that shifts; an outage beside a broken table; a table that moves; a database that lists new tables for ever. Cited: notion-lists.test.ts `lists 1,250 tables, each in a database of its own`, `is a bad answer behind a cursor` (empty 204), `goes on to the pages when one table alone is too large for a search` | holds: each table once, calls bounded; the search part of finding 1 repaired |
| H11 | New: floods of 100,000 columns, names, pieces of text and options; 65 levels and more; traps on what is looked at; long labels in every row; numbers past 2^53 and past any number; answers of 4 MB and one byte more. Cited: notion-cells.test.ts `limits` | findings 1 and 2 repaired; big numbers are a known limit |
| H12 | New: 400 with the code `rate_limited`, 406, 409, 414, 502, 503, 504, 529; five odd `Retry-After`; 429, 503 and hangs for ever; 403 and 404 after page 1; queries slow by their size; the pace between any two calls. Cited: notion.test.ts `refusals`; notion-connector.test.ts `errors` | holds: ends after a day as the runner says; at most 180 calls in 60 s |
| H13 | New: people without name or person, guests, a group; 403 on people while rows are read; zones without offset, ends without start, days that do not exist; formulas of another type in each row. Cited: notion-lists.test.ts `takes what is odd about one person`; notion-cells.test.ts `dates` | holds: each odd value empty and counted |
| H14 | New: connection removed between two calls of one page; its feature or that of all connectors off; another tenant; two connections read in turn, with equal ids and other names. Cited: harden.test.ts A1 and A10 | holds: nothing handed on, nobody asked, no shared state |

## Findings

Repaired in the files of the track:

1. **Medium. One answer could hold the thread all tenants share for 6 to 7.5 s.** `callConnector` searches each text of an output for the token by itself, so 4 MB of short texts (60,000 names in a row, a schema with 100,000 names, a search that carries every schema) blocks it. Repair in `connectors/types/notion.ts`: over 100,000 texts an answer is `too_large`, and the runner asks for fewer rows; a search hands on only id, kind, trash and parent. Tests: H11 `a flood of short texts is too large`, `of short texts at most 100,000 go through`, `a row that is too large by itself`; H10 `a search hands on where a table stands`. What still goes through takes up to about 2 s (calculated from 18 microseconds a text).
2. **Medium. Long option labels could fill the memory.** An answer of 0.75 MB became 1.2 GB of cells, since an option chosen by its id stands for its saved label. Repair in `intake/sources/notion.ts`: over 64,000,000 characters a page is `too_large`. Test: H11 `labels of saved options in every row`.
3. **Low. The id of a row was handed on as the vendor wrote it**, while links to it are written in one form, so links could fail to match. Repair in `notion-cells.ts` (`rowOf`). Test: H5 `the id of a row has one form`.
4. **Low. A token written with a JSON escape as the next cursor became `[secret]` after the check**, and was kept as the next place. Nothing leaked and no request held it, but the read ended `cursor_expired`, which says to read anew, in place of `bad_answer`. Repair: `isNext` in `notion-lists.ts`, used by the rows and the lists. Test: H9, `the token with an escape`.
5. **Low. Two columns whose names both become `[secret]`: one is lost.** In a read of rows it is counted `column_missing`; the list of columns says nothing. No value lands in another column. Not repaired: the names are one before our code sees them. Test: H9, `a known limit: of two columns`.

For the orchestrator, in shared files this step must not change:

6. **Medium, known before** (docs/THREAT_MODEL.md, "Data from a connected platform"). A token split over two pieces of a text, or with U+0000 inside, is joined in a cell. Only someone who has the token can write it there. Pinned by two tests in H9.
7. **Medium.** The cause of finding 1: `packages/server/src/connectors/call.ts:192-203` (`cleanJson`), used at `:662`. `cleanData` (`:211`) searches all texts at once. Other connectors with `cleanSecrets` may be open to the same; that was not looked at.
8. **Low.** `packages/server/src/intake/sources/run.ts`, `callVendor` (from line 325), drops the wait and the reason that a 429 gives.

Open at high: 0

Known limits:

New or pinned in this step:
- A table whose description alone has more than 100,000 texts (about 12,500 options with id, name, colour and description) cannot be read. Before the repair up to 20,000 options were kept. The vendor advises at most 50 KB for a description.
- Pages of rows with many columns can be asked for with fewer rows, so such a read makes more calls.
- Numbers past 2^53 lose their last digits.
- The cursor of a read names no table. With a cursor of the vendor in it another table ends `cursor_expired`; with only the start of a window it reads on from that minute. The runner keeps the state of each object by itself.
- One of two columns whose names are cleaned to the same text is lost (finding 5).

From the brief; not every one was tried again here:
- **A row put into Notion's trash never shows up in a read of changes**: only a full read and a comparison of ids finds it.
- The wait and the reason of a 429 are dropped by the runner (finding 8). Two reads at once share one budget. Lists have no pace of their own (`Paged` has no `waitMs`).
- Changes of formulas, rollups and the other side of a relation move no time.
- Two edits of one row within one minute, between two groups of a wide table, are not seen; the next read of changes repairs the row. A list filled by a second call can be newer than its row, repaired the same way.
- A row restored from the trash is missed by reads of changes if restoring does not move `last_edited_time`; the live check asks it.
- A wide table whose ties come in another order per group is refused. So are exactly 10,000 rows in one minute with later rows behind them.
- A formula over more than 25 links counts 25; a rollup of texts over 25 stays cut. At most three further calls a page: cuts beyond them stay and are counted.
- A relation to a table that is not shared shows only through a rollup.
- A row that takes the vendor longer than 3 s by itself never comes (the vendor allows a request 60 s).
- One partial row (`{object, id}`, no time) ends a table with `bad_answer`; so does a page of rows that lacks all of three or more columns asked for.
- A wrong empty first answer is an empty table. A currency changed during a read keeps the old code.
- Tables of more than 500 fields or three groups lose columns with a notice.
- The list of tables can be short: it ends at 200 search pages, ten pages of the page search and 2,500 ids, with a notice. A table every pass skips and nothing else names is missed. A table only its database names, moved while the list is read, can be missing without a word.
- KIMP20 to KIMP22 do not cover wide tables.
- A new form of cursor at the vendor stops reads. A token removed during a run ends `refused` (run.ts:206).
- Vendor cursors that take turns inside one minute repeat rows until the limit of 250,000 rows of the object.

Tests changed: four expectations in `packages/server/test/intake/sources/notion-connector.test.ts`, because a search now hands on less of each result (finding 1). An odd result comes as `null` and is still counted by the source. No test was removed or skipped.

Deviations:
- The 180 calls in 60 s are proven by the least time between any two calls of a read (their pace, but for eight), which 181 calls in a minute would break. A read of that many calls would take over a second.
- Finding 5 is a known limit and not a repair, as the brief allows.

Searched for existing code (rule 14): nothing, since these are tests and repairs of platform-specific code. No dependency was added.

Choices are in docs/DECISIONS.md, five lines `TIMPVNS08`.

Skipped: nothing of this step. The live check against Notion belongs to TIMPVNS10.
