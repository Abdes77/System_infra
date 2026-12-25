# Draft of TAS1S02c: notes for the builder

Base: 6262b36fa. Patch: s02c.patch (`git apply --index`). Nothing committed. No step report was written.

## Run, with result
- `tsc --noEmit` in packages/server and packages/db: exit 0. The server's tsconfig covers `src` only, so the two new test files were also type-checked with a temporary tsconfig: no error in them.
- `biome check` on the 9 changed code files: clean.
- `turn-store.test.ts` (42), `turn-budget.test.ts` (16) and `packages/db/test/assistant-turns-table.test.ts`: 140 passed in all, three times in a row, one worker.
- Against a database of its own, `s02c_draft` on 127.0.0.1, migrated from empty, through a vitest config outside the repository without the global setup. Dropped at the end. No existing database was connected to by the tests. The migration of the new database did run under the shared local roles.
- Eight deliberate faults in store.ts, one at a time, each made at least two tests fail: no user lock, state not checked, lease not checked, no `for update`, release keeps the lease, owing ignored on cancel, cancelled state overwritten, size measured in JS. store.ts was restored and compared.

## Not run
- `pnpm verify`, `pnpm test`, `verify.mjs --only lint` and `--only check` (all the static checks: log-tables, db-access, markers ...), the split, multi and logs-v2 variants, export-delete and swap tests, the slow upgrade test.
- `trailOf` in turns-support.ts reads `tenant.audit_log` and `tenant.outbox` (as the tests in test/ai do), so it finds nothing under `LOGS_TEST_FLAG=v2`.
- The same tests under the repository's own vitest.config.ts (shared worker, `isolate: false`) and under load.

## Decisions the brief left open (six are in DECISIONS.md)
1. `overLimit` answers a code AT the limit, not only past it: it is asked before a next step. `runModelSteps` with `maxSteps: 0` would still run one step, so at 12 steps it must stop. Price: a turn with exactly 30 tool calls gets no further step to answer in.
2. `counters` in `addCalls` and `LastWrite` are differences since the last write and are added. `cutSteps` is the new VALUE, not a difference. `toolCalls` is not worked out from the entries: the caller gives it.
3. `leftTurns` finds cancelled turns that owe their end at any age; `olderThanMs` is for working ones only (rule 7 read literally). Free since = `updated_at`, else `lease_until`.
4. A cancelled turn stays `cancelled` whatever state `saveTurn` is given. By `LeftTurn` a patch without an ending state is a TypeError.
5. `insertTurn` with a known id of the same user: `created: false`, `lease: null`; the caller may then call `takeLease`. Unknown or foreign ids throw `NotFoundError`; `cancelTurn` and `readTurn` answer null.
6. `takeLease` names the nearest cause: a turn held by another call is `held` even when the user has three leases.
7. `parts` have the same limit and the same code `calls_full` as `calls`.
8. `cancelTurn` also sets `code` to null (`declined` belongs to a working turn). `files`, `grounds` and the counters stay: ids and numbers.

## Names (added to the brief's interface)
- `commitTurn(db, actor, verb, turnId, write)`: the `commitChange` around `addCalls`/`saveTurn`; S02e needs it for the write between two steps. Audit actions `assistant.turn_start|lease|calls|release|cancel`.
- `turnDetail`, `turnEvent`: for S03a and S03c, whose own `commitChange` writes the turn: they must put `turnEvent` among their events.
- `hasRoom(tx, turn, calls, parts?)`: "asks for room before the save"; works in a read too.
- `TurnFullError` (`code: 'calls_full'`), `TurnNotStoredError`, `EMPTIED` (what every end empties), types `NewTurn`, `NewCall`, `TurnPatch`, `UsedSince`, `NotedGrounds`, `TurnPart`.
- `TurnRow` has two members that are no column: `leaseLeftMs` and `pastExpiry`, by the database's clock.
- `owesEnd(alias)` is a SQL condition (a function of the alias), not a boolean.

## Traps for later steps
- S03c: with `lease: null`, call `saveTurn` BEFORE the proposals get their `conversation_id`. Afterwards a cancelled turn owes nothing and `lockLeft` refuses it, and the whole end rolls back.
- S03d: `owesEnd` must be asked in its own statement after the row lock. In one statement with the lock it reads the old snapshot of `ai_proposals`.
- `releaseTurn` throws `TurnFullError` when its last write does not fit: nothing is written and the lease is still held. The caller must then end the turn.

## Doubts
- `lockLeft` knows no age. If a turn is on `endLeft`'s list and the browser takes and releases it before `endLeft` reaches it, it is ended although it was used a second ago. Rule 2 allows it; S03c could compare `updated_at` under the lock.
- `jsonText` in store.ts repeats the regular expression of `storableJson` in packages/server-admin/src/audit.ts, which `packages/server` may not import. A reviewer may call it a second implementation; the cure is to move it to a shared package, which I did not do because it changes a staff package.
- `now()` is the start of the transaction. After a wait for a lock the lease is shorter by that wait (at most 5 s, so 35 s are left) and a lease just over can still count as live. Both err on the safe side.
- The count of leases relies on `read committed`, the server's default (checked locally). `runWriteTransaction` does not set the level itself.
- The test of the lock on tenant and user repeats the text of the lock's key; if the key changes, that one test must follow.
- `MODEL_PRICES` knows the 5.5 models and Fable 5.2 only; a model id with another suffix is counted at the dearest price and reaches 0.50 dollars sooner.

## Brief and code
- "never in an archive" also stood in packages/db/src/schema/tenant.ts and in comments of two db tests; corrected there too. The SQL of 4610 is untouched.
- docs/ARCHITECTURE.md got no section; the brief asks for none.
- Rule 14: no search needed (special to the product). Reuse: `commitChange`, `groundsWithHistory`, `costOf`, `collectGrounds` through it.
