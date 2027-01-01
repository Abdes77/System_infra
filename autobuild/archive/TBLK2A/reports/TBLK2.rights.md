STATUS: DONE

# TBLK2 · Repairs after the independent rights review

Nothing of this track is in `main` yet.

## F1 (must): `inbox.leads` told an unread count that its twin does not

- Wrong: a person from whom `lastMessageAt` is hidden gets no list from `inbox.leads.list`. The view sorted by name gave them `unreadCount` of every lead they may read, and no other procedure tells it.
- Changed: `hiddenWith` of the join in `packages/server/src/procedures/views/inbox.ts` ties `unreadCount` to `lastMessageAt`, as `lastInboundAt`. It is in `hidden`, in no row, and refused in a filter or a sort like a column that is not there.
- Shown by: `review-60.test.ts` (F1), `records.test.ts` ("the time of the last message is hidden").
- Expectations changed, because they were the fault: in `records.test.ts` the line that wanted an unread count for this person. Three more places said the same and had to follow: the exact `hidden` list two lines above it, the hidden columns of `timeless` in the seed `inbox.ts`, and `seenBy` in `twins.test.ts`, which looks for hidden columns in the twin: `records.list` has no such value to look at, as with `lastInboundAt`. Filter and sort by the count were added to the case in `records.test.ts`.
- Text: correction 17 in `autobuild/SPEC.md`, new lines in `docs/DECISIONS.md`. The brief of TBLK2S09 names all three columns.

## F2 (should): `codeSql` made SQL from any text at any time

- Changed in `packages/server/src/module-views/sql.ts`: while `where` or `hidden` of a view runs, `codeSql` throws a plain `Error` (answered as 500, without the text in it). Both makers of the staff app go through the same `sqlViewFor`. Uses at module load are as before.
- Why this way: both functions end without a wait, so a count around them is of that one call, whatever other requests run. The async context of a request was tried and not taken: a module loaded for the first time while a view answers inherits it, so its constants would be refused.
- Limits: `codeSql` does not throw in `can` and `finish`, nor after a wait. They run after the statement is sent, and the text in a fragment cannot be read outside `sql.ts`, so what they make does not reach that statement. Two things are not caught: a fragment that code made there, kept in a variable of its module and used in a later call, and a view that is itself made anew inside a request. No view does either.
- Shown by: `review-60.test.ts` (F2); `sql.test.ts` ("`codeSql`": free again after the error, two requests at once, a module loaded late, `late-constant.ts`); `makers.test.ts` of the staff (both makers).

## F3 (low): a view's own fault answered as `invalid_cursor`

- Changed in `sql.ts`: the range of a key of `order` is held against the caller only where `query.after` is read. A row with such a value is `view …: "order" has a row whose value is no int`.
- Shown by: `sql.test.ts` ("by a value that is no int ..."): a fraction, a number too large and a text, in a row and in a cursor.

## F4 (low): two cases missing in `chunk.test.tsx`

- Added: a feature or a grant taken away while the chunk loads (`unavailable`, no request) or given (`success`, one request); only the code or only the catalogue failing, then both asked for again.
- No fault found; no code changed. The file mocks the catalogue for each case now, so that it can fail.

## Commands

With the two source files put back to HEAD, the new and changed tests of F1, F2 and F3 failed, both of the reviewer's among them. One case beside them failed too ("a row has each value ..."): the failed case before it left its transaction open on the connection they share. That case now ends its request in a `finally`.

With the repairs, `VITEST_MAX_WORKERS=3`, two at a time:

| What | Result |
|---|---|
| `packages/server/test/module-views` | 7 files, 219 passed |
| `packages/server-admin/test/module-views`, `packages/server/test/assistant`, `packages/runtime/test/modules` | 39 files, 1656 passed |
| `packages/server/test/isolation/procedures*` | 3 files, 1376 passed |
| `packages/server/test/inbox` | 101 files, 1967 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| after the `finally` above: `sql.test.ts`, typecheck, lint | 36 passed; exit 0 each |

`pnpm verify` as a whole was not run, as ordered.

Deviations: none beyond the expectations named under F1.

Skipped: none.

## Independent check of these repairs

Done on fcd3edea8b by a reader who did not see the work: may land, no must and no should. It ran the tests above again with both source files put back (they fail), 26 forged cursors against a view with its own order (all refused but the two that are in range, none a 500), 30 overlapping calls and nested views against `codeSql`. One low point stays open for TBLK2S12: an async `where` or `hidden`, which the types refuse, is refused at run time too, but leaves a promise nobody waits for.
