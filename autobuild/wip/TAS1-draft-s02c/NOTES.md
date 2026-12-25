# Draft of TAS1S02c: notes for the builder

Base: 6262b36fa. Patch: s02c.patch (`git apply --index`). Nothing committed. No step report was written.

## The nine points of the brief (tests in turn-store.test.ts unless named)
Each was checked with a deliberate fault in the code: at least one test fails without it, and the code was restored (checksums compared).
1. 30 tool calls allowed: done. turn-budget "toolCalls: the 30th is allowed and answered from, the 31st is not".
2. A cancel makes no room at once: done. "is not given again at once for turns that were cancelled"; "is not kept from others by the end of a turn cancelled long ago".
3. `freeForMs`: done. "is refused when it was used again since it was found, unless it is past its day".
4. `takeLease` does not wait for a row: done. "does not wait for a slow write of a turn, nor makes the user's other turns wait".
5. Cancelled, owed, owes no longer: done. "that owed its end and no longer does is still found, and only emptied"; "that still holds its <column> is found" (six columns).
6. Errors of the database: done. The describe "an error of the database" (every function with an id that is no uuid; a real 55P03 and 57014; four codes and none by a made error).
7. `calls_full` in `insertTurn` and `saveTurn`: done. "and first entries that are too large are `calls_full`, with nothing stored"; "are refused as `calls_full` too when a write takes the place of the stored ones".
8. Guards: done. "cannot write past a changed state / lease, even if the lock were missing"; "that owes its end gets one, when a second one waits for the first".
9. Comment on `conversationId`: done (on `NewTurn` and on `insertTurn`); a comment has no test.

## Run, with result
- `tsc --noEmit` in packages/server and packages/db: exit 0. The server's tsconfig covers `src` only, so the test files were also type-checked with a temporary tsconfig: no error.
- `biome check` on the 9 changed code files: clean.
- `turn-store.test.ts`, `turn-budget.test.ts` and `packages/db/test/assistant-turns-table.test.ts`: 163 passed, one worker.
- Against a database of its own, `s02c_fix` on 127.0.0.1, migrated from empty, through a vitest config outside the repository without the global setup. Dropped at the end. The migration did run under the shared local roles.

## Not run
- `pnpm verify`, `pnpm test`, `verify.mjs --only lint` and `--only check` (all the static checks: log-tables, db-access, markers ...), the split, multi and logs-v2 variants, export-delete and swap tests, the slow upgrade test.
- `trailOf` in turns-support.ts reads `tenant.audit_log` and `tenant.outbox` (as the tests in test/ai do), so it finds nothing under `LOGS_TEST_FLAG=v2`.
- The same tests under the repository's own vitest.config.ts (shared worker, `isolate: false`) and under load.

## Decisions the brief left open (the main ones are in DECISIONS.md)
1. `updated_at` of a cancelled turn stays the time of the cancel: its end does not move it. Otherwise ending three old cancelled turns at the start of a `send` would take the three places of that `send` for 20 seconds.
2. `counters` in `addCalls` and `LastWrite` are differences since the last write and are added. `cutSteps` is the new VALUE, not a difference. `toolCalls` is not worked out from the entries: the caller gives it.
3. `leftTurns` finds cancelled turns at any age; `olderThanMs` is for working ones only. Free since = `lease_until` when there is one, else `updated_at`.
4. A cancelled turn stays `cancelled` whatever state `saveTurn` is given. By `LeftTurn` a patch without an ending state is a TypeError.
5. `insertTurn` with a known id of the same user: `created: false`, `lease: null`; the caller may then call `takeLease`. Unknown or foreign ids throw `NotFoundError`; `cancelTurn` and `readTurn` answer null.
6. `takeLease` names the nearest cause: a turn held by another call, or whose row is being written, is `held` even when the user has no room.
7. `parts` have the same limit and the same code `calls_full` as `calls`.
8. `cancelTurn` also sets `code` to null (`declined` belongs to a working turn). `files`, `grounds` and the counters stay: ids and numbers.
9. An id that is no uuid is `TurnNotStoredError` (22P02), not `NotFoundError`: the API checks the form of ids before.

## Names (added to the brief's interface)
- `commitTurn(db, actor, verb, turnId, write)`: the `commitChange` around `addCalls`/`saveTurn`; S02e needs it for the write between two steps. Audit actions `assistant.turn_start|lease|calls|release|cancel`.
- `turnDetail`, `turnEvent`: for S03a and S03c, whose own `commitChange` writes the turn: they must put `turnEvent` among their events.
- `hasRoom(tx, turn, calls, parts?)`: "asks for room before the save"; works in a read too.
- `LeftTurn.freeForMs` (optional; point 3).
- `TurnFullError` (`code: 'calls_full'`), `TurnNotStoredError` (only SQLSTATE classes 22 and 23, for reads too), `EMPTIED` (what every end empties), types `NewTurn`, `NewCall`, `TurnPatch`, `UsedSince`, `NotedGrounds`, `TurnPart`.
- `TurnRow` has two members that are no column: `leaseLeftMs` and `pastExpiry`, by the database's clock.
- `owesEnd(alias)` is a SQL condition (a function of the alias), not a boolean.

## Traps for later steps
- S03c: `endLeft` and the job pass `freeForMs` (their `olderThanMs`); the caller that ends its own refused turn does not.
- S03c: the end of a cancelled turn must write `EMPTIED`, or `leftTurns` finds it for ever. The row does not say whether the turn still owes: the end sees it from the turn's proposals without a conversation; with none it writes `EMPTIED` only, no message. `saveTurn` does not enforce either.
- S03c: with `lease: null`, call `saveTurn` (or `lockLeft`) BEFORE the proposals get their `conversation_id`: the lock on the turn comes first, and an emptied cancelled turn that owes nothing is refused.
- S03d: `owesEnd` must be asked in its own statement after the row lock. In one statement with the lock it reads the old snapshot of `ai_proposals`.
- `releaseTurn` throws `TurnFullError` when its last write does not fit: nothing is written and the lease is still held. The caller must then end the turn.

## Doubts
- The count of point 2 takes every turn cancelled in the last 20 seconds, as the brief says, also one that no call was working on (waiting for a permit): such a cancel takes a place for 20 seconds that it did not have.
- `now()` is the start of the transaction. A cancel that waited for the row (at most 5 s) counts its 20 seconds from before the wait, so its place may be free up to 5 s before the model call ends. A lease given after a wait is shorter by that wait (35 s are left), and a lease just over can still count as live; those two err on the safe side.
- `jsonText` in store.ts repeats the regular expression of `storableJson` in packages/server-admin/src/audit.ts, which `packages/server` may not import. A reviewer may call it a second implementation; the cure is to move it to a shared package, which was not done because it changes a staff package.
- The count of leases relies on `read committed`, the server's default. `runWriteTransaction` does not set the level itself.
- The test of the lock on tenant and user repeats the text of the lock's key; if the key changes, that one test must follow.
- `MODEL_PRICES` knows the 5.5 models and Fable 5.2 only; a model id with another suffix is counted at the dearest price and reaches 0.50 dollars sooner.

## Brief and code
- "never in an archive" also stood in packages/db/src/schema/tenant.ts and in comments of two db tests; corrected there too. The SQL of 4610 is untouched.
- docs/ARCHITECTURE.md got no section; the brief asks for none.
- Rule 14: no search needed (special to the product). Reuse: `commitChange`, `groundsWithHistory`, `costOf`, `collectGrounds` through it.
