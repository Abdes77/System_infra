# Keeper's repairs 7 (chain C)

Branch `claude/keeper-repairs-7-c`, from main fccd63fb6.

## Item 1: the linear-time test of the answer text

State: first review "reject" (the 5 s limit still decided under load; what V8 copies by itself was not counted; six kinds of quadratic plant escaped). Repaired in 76f148e70, second look under way.

- Added: bytes of memory taken (V8's allocation profile) as a fourth count; built-in methods charged for what they are given and make; list items and paragraphs; an own limit of 120 s; the tripwire takes the best of 30 readings. 14 plants, the escaped ones among them, all red.

- Counted, not timed (`packages/blocks/test/chat/work.ts`): own source run, steps of matching, characters in built-in methods. Same figures in every run. No product file changed.
- The parser had no fault: per character the work at 64,000 characters is never more than at 8,000, in all 14 families and one added.
- Planted, each alone, each red in the counting test: a rescan from the start per character of a link target; a slice per marker; nested repetition after an address; `[...]+$` after an address; a copy of the blocks so far per heading; a walk over them per heading; a link label that reaches past the next bracket; emphasis that reaches past the next marker; a U+2028 left in a heading of spaces (red only in the added family).

## Item 2: the last answer after a refused read (order 528)

State: built, first review "accept with points", the points repaired, second look under way. Open: K6 before and after, browser suites, `pnpm verify`.

- Reproduced (red on main): useRecords, useLabels, usePeople, useComputed, useDataSourceRows, the search box; the blocks list, board and calendar draw the old rows, a list draws refused labels. useRecord, useTotals and useTimeline keep the data too, but the detail and figure blocks draw none of it. TUI10's reading holds everywhere.
- Repair: `followRefusals` in `packages/runtime/src/data/cache.ts`.
- First review: 13 plants red, 14 green; three medium points (flicker between error and loading, relatives kept when their new read fails, an answer under way trusted). Repaired, each with a test; 17 plants of the builder on top, all red but one that changes nothing.
- Second look (0812d1ae7): the first review's points closed with offline use off; one medium point with it on (a relative in doubt answered from the cache or the device), one low (an emptied cache still knew the refusal), four plants green. Repaired and tested in 7cc29b435; a last look is under way.
- Browser suites, on a machine under load and while the sources were being edited: board, calendar, list green; several device and two-users cases red. Run again on untouched files: two-users 9 of 9, search 1 of 1; device under way. The sources of the first run were edited while its server served them, which gives the page two copies of a module.

## Item 3: the lifecycle case near its 5 s limit (order 634)

State: reviewed, "accept with points"; the one point repaired as the reviewer tested it, and a little more: the deleted tenant has a cancelled export, a whole export and a longer retention before it goes, as the one tenant of the old case had. The reviewer's two plants that had stayed green (an exported or cancelled operation leaks only once its tenant is deleted) are red now; its other 21 were red. The deleted case takes 1.1 s.

- Measured under load (load average 9 to 13): stopped export 1.2 to 2.0 s, whole export 1.1 to 1.9 s, deletion 0.5 s, all calls of the procedures together under 0.2 s. The procedures cost nothing; three long jobs in one case did.
- Repair: three cases, a tenant each, 1.2, 1.5 and 0.7 s in the same load; no limit raised.

| Assertion of the old case | Now in |
| --- | --- |
| more than 5 lifecycle procedures; the answered ones are all of the contract | the case on the contract (the three lists) and `done` in each case (it asked its list) |
| every answer is 200 and holds no marker | `call`, in all three |
| the export stands `running`, its cursor holds the marker | case 1 |
| `operations` while it stands, `cancel`, the tick | case 1; `operations` is asked again after the cancel |
| the file behind `exportLink` is 200 and holds the marker | case 2 |
| `setRetention`, `retention`, `archiveRuns` | case 2; `operations` of a done export as well |
| `deleted: true`, `certificate`, `operations`, `archives` not empty | case 3 |
| the files behind `archiveLink` are 200 and hold the marker | case 3 |
| staff audit rows are written and hold no marker | `done`, in all three |

- Planted, each alone in `procedures/lifecycle.ts`: a value in each answer (operations of a running, cancelled, exported and deleted tenant, cancel, exportLink, retention, setRetention, archiveRuns, certificate, archives, archiveLink) and in the staff audit rows of cancel, exportLink and archiveLink, and a procedure the test no longer asks: 17 plants, all red in the case they belong to.

## Item 4: "load more" with an old cursor

State: reviewed, "accept with points", all low; no loop with the calendar's page loader. Repaired in 225bca47d: a list of several pages too starts over once only; a looping list fails its test instead of hanging it.

- Reproduced: the list stayed at its first pages with an error, and every further "load more" sent the same old cursor.
- Repair: `startsOver` and `nextPage` in `packages/runtime/src/data/cache.ts`; lists and timelines. Tests: `packages/runtime/test/data/stale-cursor.test.tsx`.

## Item 5: the parallel totals test red on GitHub

State: done. Review: accept with two low points (a late refusal still reached its caller and the console), both repaired with a test. Seven plants of the reviewer, all red. Causes and repair: `docs/DECISIONS.md`, K7R5.

- Shown on main's file: workers held by a second program, all four cases 0; counts of an emptied table, the two table-storage cases 0, as on GitHub.
- Now: green in both states (a wait of about 5 s while the workers were held for 16 s); red when the statement runs with tenant B's id.
- Other tests of main that ask for launched workers: only `packages/records/test/rollup/isolation.test.ts` (it waits up to 60 s already, but takes no counts, so the first cause can still reach it: finding K7-F4). `packages/records/test/totals-k3-repair.test.ts` and `packages/db/test/totals-tables.test.ts` ask for planned workers only; the second takes its counts itself.

## Item 6: a file of the first person saved in the second's browser (order 696)

State: done. Review: accept with two low points (a late refusal still reached its caller and the console), both repaired with a test. Seven plants of the reviewer, all red.

- Reproduced on main (`packages/runtime/test/render/late-download.test.tsx`): the first person asks, the second signs in, the answer arrives: `items.csv` and `Home.pdf` are saved, and the report of an import is handed over.
- Repair: `OwnCache.mine` in both places, no second way.

## Item 5, after its review (03:28 UTC)

Verdict: accept with points; both causes reproduced by the reviewer on main's file. Its first point was real: a leak only in the workers stayed green in 5 of 12 runs (main's file: 6 of 12), because the leader had read every row before a worker started. Repaired with `parallel_leader_participation` off (the reviewer: 48 of 48 cases red with it), and the statement is now explained before and after the answer.

## Reviews closed (03:34 UTC)

- Item 1: accepted at 76f148e70; 30 of 30 runs green beside 8 busy processes; every plant that escaped the first version is red on a count. One new plant escaped (a search in a typed array, which allocates nothing): named in `work.ts`, left to the tripwire.
- Item 5: accepted at 1411822cf; a leak only in the workers is red in 12 of 12 runs.

## K6 before and after item 2 (03:43 UTC, quiet machine, two runs each)

| | navigation p95 | visited | hovered | shell |
| --- | --- | --- | --- | --- |
| before (main fccd63fb6) | 102.3 and 80.4 ms | 102.3 and 80.4 | 63.3 and 58 | 320.8 kB |
| after (3a0be8f90) | 63.6 and 83.5 ms | 63.6 and 83.5 | 49.4 and 51.5 | 322.0 kB |

Both pass the gate (150 ms, 350 kB). Not slower; the difference between two runs of one version is as large as that between the versions.

## Checks on the merged head (5bc778d14, with main f4948a84c)

- `pnpm check`, `pnpm lint`, `pnpm typecheck`: ok; frozen ok (54 files), e2e-gate ok (0 exceptions).
- packages/runtime, packages/blocks and apps/client: 161 files, 2,560 tests, all green.
- One whole `pnpm verify` (50 minutes): exit 1, 110,762 tests green, 63 skipped, ONE red: `packages/server/test/intake/ai-map-request.test.ts:610`, a limit of one second read from the clock (1,158 ms on the full machine); alone green 3 of 3. Not our file; K7-F6. No other known red showed.
- `pnpm test:e2e` whole (5bc778d14): 209 of 209 green, ended 05:14 UTC.
