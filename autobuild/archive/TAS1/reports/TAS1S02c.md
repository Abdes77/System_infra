STATUS: DONE

# TAS1S02c · The stored turn: lease, entries, cancel, time and limits

Verify: exit 0 in 2079 s

(`.tmp/tas1/verify-TAS1S02c.log`, one full `pnpm verify`; no code changed after it. Longer than the 17 to 27 minutes of the brief: 35.)

The draft in `autobuild/archive/TAS1/wip/TAS1-draft-s02c/` was read whole, applied, checked against the brief and its nine points, changed in one place (see Deviations) and its folder deleted.

## Done when

Command for all of it: `npx vitest run packages/server/test/assistant packages/db/test/assistant-turns-table.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/boundary/audit.test.ts` gives `Test Files 17 passed (17), Tests 672 passed (672)`. Test names below are of `turn-store.test.ts` unless named.

- **attempts, ten at once, three turns, after its time**: "counts the calls that held it: 0 without one, then 1"; "is given to one of ten that ask at once"; "is on three turns of a user at most: ten sent at once"; "is on three turns at most: ten taken at once, and a fourth when one is given back"; "writes nothing after another call took it".
- **leftTurns, lockLeft, busy release**: "with a <state> proposal keeps its text and is found for its end" (four states, each in a new and an existing conversation); "that owes nothing is emptied at once, whoever holds its lease"; "is locked for its end when it is free, was never held, or is past its day"; "is refused once it ended, is a colleague's, or is not there"; "is not counted when it was only busy, and never below 0".
- **Cancel between a look and the write**: "writes nothing when the cancel comes between its look and its write"; "gives the lease back with its last entries, and the next has it at once".
- **Same id twice, colleague, other tenant, expired**: "once, when the same id comes twice at once"; "not under a colleague's id, which is answered as an unknown one"; "and is unknown in another tenant, where the id is that tenant's own"; "is not given for a held, an ended, a cancelled or an expired turn".
- **Rollback, grounds, calls_full**: "leave nothing when their transaction rolls back"; "keep 200 grounds, and an overflow for good"; "fill `calls` to its last byte, and past it are refused before the database refuses"; "measure numbers and parts as the database writes them".
- **Budget edges**: `turn-budget.test.ts`, every edge named in the brief; "is nowhere later than the specification and the function that runs it".
- **No text in audit or event**: "holds ids, state, code and numbers, never what was typed or asked".
- **The nine points**: 1 `turn-budget` "toolCalls: the 30th is allowed and answered from, the 31st is not"; 2 "is not given again at once for turns that were cancelled: their model may still run"; 3 "is refused when it was used again since it was found, unless it is past its day"; 4 "does not wait for a slow write of a turn, nor makes the user's other turns wait"; 5 "that owed its end and no longer does is still found, and only emptied"; 6 the describe "an error of the database"; 7 "and first entries that are too large are `calls_full`, with nothing stored", "are refused as `calls_full` too when a write takes the place of the stored ones"; 8 "cannot write past a changed state / lease, even if the lock were missing", "that owes its end gets one, when a second one waits for the first"; 9 the comments of `NewTurn.conversationId` and `insertTurn`.
- **Second review of the tables**: `packages/db/test/assistant-turns-table.test.ts` "read no row under the exclusive lock of 4611: 4613 alone validates its checks". "Never in an archive" corrected in `tenant-tables.ts`, `schema/tenant.ts`, `docs/HOWTO.md` and test comments, with a DECISIONS line.
- **Do the tests see a fault?** I broke `store.ts` in ten places, one at a time (no `skip locked`, no user lock, cancelled turns not counted, no lease check in `lockTurn`, no guard in the `update`, `confirmed` missing in `owesEnd`, no owner check, `unused` ignored, no size check in the insert, parameters left on errors). Each made at least one test fail; the file was restored and compared.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0.

## Notes

Names: added to the brief's interface: `commitTurn`, `turnDetail`, `turnEvent`, `hasRoom`, `LeftTurn.freeForMs`, `TurnFullError` (`code: 'calls_full'`), `TurnNotStoredError`, `EMPTIED`, and the types `TurnState`, `TurnActor`, `NewTurn`, `NewCall`, `TurnPart`, `TypedRange`, `TurnPlace`, `TurnPatch`, `UsedSince`, `NotedGrounds`, `MoreOfCall`, `LimitCode`. `TurnRow` also has `leaseLeftMs` and `pastExpiry`, by the database's clock. `owesEnd(alias)` is a SQL condition.

For later steps:
- `counters` are differences, `cutSteps` is the new value.
- `releaseTurn` throws `TurnFullError` when its last write does not fit: nothing is written and the lease is still held, so the caller must end the turn.
- S03c: the end of a cancelled turn writes `EMPTIED`, or `leftTurns` finds it for ever. By `LeftTurn`, `saveTurn` comes before the proposals get their conversation. `endLeft` passes `freeForMs`.
- S03d: ask `owesEnd` in a statement of its own after the row lock.
- An id that is no uuid is `TurnNotStoredError` (22P02), not `NotFoundError`: the API checks the form first.

Known and accepted: every turn cancelled in the last 20 seconds takes a place, as the brief says, also one no call was working on. `now()` is the start of the transaction, so a cancel that waited for the row counts its 20 seconds from before the wait and may free its place that much too early.

Rule 14: no search; the step is special to the product. No package or file was added from outside.
Reuse: `commitChange`, `groundsWithHistory` (and `collectGrounds` through it), `costOf` and `MODEL_PRICES`, `storableJson`, `newId`, `NotFoundError`.

Deviations:
- The draft held a second copy of `storableJson` of `packages/server-admin/src/audit.ts`. That function is moved unchanged to `packages/server/src/storable-text.ts` (new export `@erp/server/storable-text` in `packages/server/package.json`); the staff API's `audit.ts` imports it and exports it on, so its callers and tests are unchanged. Outside "Owns", but the alternative was a duplicate. DECISIONS line written.
- `packages/db/src/schema/tenant.ts` and comments of two db tests also said "archive"; corrected too.

Skipped: none.
