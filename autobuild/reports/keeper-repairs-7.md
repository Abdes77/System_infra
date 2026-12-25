# Keeper's repairs 7 (chain C)

Branch `claude/keeper-repairs-7-c`, from main fccd63fb6.

## Item 1: the linear-time test of the answer text

State: built, waits for its independent review.

- Counted, not timed (`packages/blocks/test/chat/work.ts`): own source run, steps of matching, characters in built-in methods. Same figures in every run. No product file changed.
- The parser had no fault: per character the work at 64,000 characters is never more than at 8,000, in all 14 families and one added.
- Planted, each alone, each red in the counting test: a rescan from the start per character of a link target; a slice per marker; nested repetition after an address; `[...]+$` after an address; a copy of the blocks so far per heading; a walk over them per heading; a link label that reaches past the next bracket; emphasis that reaches past the next marker; a U+2028 left in a heading of spaces (red only in the added family).

## Item 2: the last answer after a refused read (order 528)

State: built, first review "accept with points", the points repaired, second look under way. Open: K6 before and after, browser suites, `pnpm verify`.

- Reproduced (red on main): useRecords, useLabels, usePeople, useComputed, useDataSourceRows, the search box; the blocks list, board and calendar draw the old rows, a list draws refused labels. useRecord, useTotals and useTimeline keep the data too, but the detail and figure blocks draw none of it. TUI10's reading holds everywhere.
- Repair: `followRefusals` in `packages/runtime/src/data/cache.ts`.
- First review: 13 plants red, 14 green; three medium points (flicker between error and loading, relatives kept when their new read fails, an answer under way trusted). Repaired, each with a test; 17 plants of the builder on top, all red but one that changes nothing.
- Second look (0812d1ae7): the first review's points closed with offline use off; one medium point with it on (a relative in doubt answered from the cache or the device), one low (an emptied cache still knew the refusal), four plants green. Repaired and tested in 7cc29b435; a last look is under way.
- Browser suites, on a machine under load and while the sources were being edited: board, calendar, list green; three device cases red, to be run again alone, here and on main.

## Item 3: the lifecycle case near its 5 s limit (order 634)

State: built (e4dff2396), independent review under way.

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

- Planted, each alone in `procedures/lifecycle.ts`: a value in each answer (operations of a running, cancelled, exported and deleted tenant, cancel, exportLink, retention, setRetention, ...) and in the staff audit rows. Results: below, once complete.

## Item 4: "load more" with an old cursor

State: built (dee2b7cfb), independent review under way.

- Reproduced: the list stayed at its first pages with an error, and every further "load more" sent the same old cursor.
- Repair: `startsOver` and `nextPage` in `packages/runtime/src/data/cache.ts`; lists and timelines. Tests: `packages/runtime/test/data/stale-cursor.test.tsx`.
