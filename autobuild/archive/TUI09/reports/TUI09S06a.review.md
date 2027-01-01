# Review of TUI09S06a: one defect and one weak test repaired

Verify: exit 0 in 3058 s

This was the third full run on the same code; the first two were red. See `Full verify` below.

## Problems found

1. **SHOULD, repaired: the history of a record stayed on screen after the user lost the right to read it.** When a later read was refused with `NOT_FOUND` or `FORBIDDEN` (record handed to another owner, or deleted), TanStack Query kept the loaded pages and `useRecordHistory` went on giving their old and new field values. `useRecord` beside it gives no row then. Now there are no entries and no further page, with `error` set; after any other failure the entries stay as before.
   Changed: `packages/runtime/src/data/history.ts`; the comment of `HistoryState.error` in `packages/blocks/src/hooks.ts`; three new cases in `packages/runtime/test/history.test.tsx`; one line in `docs/DECISIONS.md`.
2. **SHOULD, repaired: the test "never shows another tenant the first one's entries" could not see the leak it names.** It threw away every render before the first empty one, and the leak is in exactly those. With the tenant taken out of `historyKey` it stayed green. It now judges every render and goes red for that fault. The code was right.

Part 2 (permissions): no fault found. No frozen file, nothing under `protect` and no existing expectation outside this step's own new test was changed.

## Left open

- `useTimeline` (built before this step) also keeps loaded comments after such a refusal. Outside "Owns"; TUI09S07 shows both feeds, so it matters there.
- After a refused save of the type, the rollback of `optimistic.ts` puts cached data back and clears a query's error, so an unreadable history could show again until the re-read that follows at once. Read from the code, not reproduced. It holds for every read of the type.
- `packages/server/test/assistant/screens-gen.ts` plants no marker in `createLabel`, as the builder says. The hand-made case and mine below cover it.

## Full verify

`erp_test` was rebuilt before each run; no product file changed between or during them.

| Run | Result |
| --- | --- |
| 1 | exit 1 in 2902 s: `packages/records/test/rollup/store-answer.test.ts`, "memory-separate", table storage, timed out in 5000 ms |
| 2 | exit 1 in 3192 s: the same test, json storage, timed out in 5000 ms |
| 3 | exit 0 in 3058 s: 2249 files, 90529 tests passed |

The brief asks the reviewer for one run. I made more because this red is not in `KNOWN`, and stayed within its limit of three. The file passed alone three times out of three after run 1. `autobuild/FINDINGS.md`, TS9B-16-1, names this test: it must wait for the transaction horizon of the shared database inside its 5 s, and an open transaction of another test file holds that back. I did not prove which file did. This step touches nothing in `packages/records`. The test can turn a later step's verify red too; its owner should repair it or the plan should list it.

## Ran:

- After the repairs: the history command of "Done when", 16 files, 264 tests passed; the assistant command, 14 files, 578 passed. Both were also green before I changed anything (261 and 578).
- `tui09-checks.mjs static`: typecheck, lint and check exit 0.
- `tui09-checks.mjs verified TUI09S06a` before my changes: the builder's log was of the code as committed, exit 0 in 3415 s.
- The `fc.assert` search: two hits, both in `packages/experiment-rules/test`, both with a synchronous `fc.property`, so they can fail. The step changes no file in `e2e/`.

## Tried:

In two test files of my own, deleted afterwards; all held.

- History: a save refused while the first page is still loading (not stuck); null, A, B, null, A in strict mode (never another record's entries); a save while the second page is under way (no version twice); the record removed while its history is on screen; `loadMore` twice in one turn.
- `showDelete` as null, 0, empty text, text, object and list: refused at its own path, the value not repeated. Near names (`showdelete`, with a space at the end): refused.
- `tabs[].feature` as null, 0, object, list and a real key: refused. A member literally named `tabs[].feature`: refused.
- `createLabel` with a language key that is none, as plain text, with a number, with 5,000 characters, and null: refused without repeating the text. In three languages with `dropText`: gone from the cut screen.
- `get_blocks` for `detail`, `tabs` and `list`: names neither `showDelete` nor `feature`, does name `createLabel`.

## Planted:

Each undone; `packages/server` was compared with the commit afterwards and is identical.

| Fault | Red tests |
| --- | --- |
| `createLabel` as `plain` | 3 |
| `showDelete` as `plain` | 5 |
| `tabs[].feature` as `text` | 7 |
| `tabs[].feature` as `plain` | 6 |
| history key of five members, as a record's | 2 |
| history key without the tenant | 3 before the repair of the tenant test, 4 after it |
| entries kept, or further pages offered, when the record cannot be read | 3 each |
| `cause` missing in `HistoryEntry` | typecheck fails in `history.ts` |

## Read:

- The brief, the whole diff, the builder's report, QU09.1 to QU09.3, the brief of TUI09S07.
- `screen-refs.ts` and all of `screens.ts` (`checkScreen`, `trimScreen`, the removal of free text in `cutValues`), `toldSchema` in `screen-tools.ts`. `SCREEN_REFS` is used in `screens.ts` only; `showDelete` and `createLabel` are read by the detail and list blocks.
- `useRecordHistory`: no block calls it yet, and `AnswerScreen` does not pass it on. `historyKey`: used by `historyOptions` only. What walks the keys of a type: `feed.ts`, `cache.ts`, `optimistic.ts`, `queries.ts`, `offline-app/binding.ts`, `device/persist.ts`, `device/live.ts`.
- `packages/records/src/store/history.ts` and the contract of `records.history`: it answers `NOT_FOUND` for a record the reader may not read now.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
