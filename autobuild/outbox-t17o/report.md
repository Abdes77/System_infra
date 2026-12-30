# Write path: the events of a change in one statement (T17O-F7)

Branch `t17o-outbox`, commit d2cf9c58c409532f364b76c2fa1c8dd47cead41a, on 9a262aa7a4 (amended after the review of b5eb8456a0: words about `feed`, the limit pinned as a number, a migrator case; no change of behaviour). Not pushed.
No test was run against a database: the SQL itself has not been executed yet.

## What changed
- `packages/db/src/write-path.ts`: `writeOutbox` checks all events, then `insertEvents` (new) writes them with one insert for the outbox and one for `jobs.due` for up to 500 events.
- `packages/db/test/write-path/events.test.ts`: new, 11 cases.
- `packages/db/test/write-path/pointers.test.ts`: one comment (the bad third event is now refused before the first is written).
- `docs/DECISIONS.md`: two lines at the end.
- `writeEvent`, and a change with a single event, keep their two one-row statements. `exports.test.ts` pins them for `writeEvent`.

## Conditions (lines of packages/db/src/write-path.ts)
- Same transaction: same `tx`, 203-204; a throw rolls all back.
- Same ids: `newId()` once per event, in event order, 199.
- Same order: `with ordinality ... order by e.place`, 79-81 and 88-90; parts in order, 197. `jobs.due.seq` is an identity column, numbered as the sorted rows are inserted.
- Checked before writing (topic, payload, time): 221-240, same checks, per event and in the same sequence, same messages (`checkedEvent`, 159). As before, the audit row is sent before `events()` is called, and a malformed `feed` is found only in `writeFeed`, after the insert; both are rolled back with the change.
- Same pointers, same answer: `run_at` is the event's time or `now()`, as `available_at`; `writeOutbox` still returns the events.
- Notification: `writeFeed` and its one tick are untouched.
- Isolation: tenant is `$1::uuid`, bound from `tx.tenantId`; no role, grant, policy, trigger or migration changed. The staff-topic trigger and the row rules act per row.
- Limit: `EVENTS_PER_STATEMENT = 500`, 72; pinned as 500 by a test, and tested at 1, 2, 500 and 501.
- Parameters only: arrays, one per column; the only text put together is the table name from the fixed pair, as before.

## Contract
Nothing under `test/contract` or `docs/contracts` changed, and I found no clause that names statements per event: tenancy.md 5.1 and 5.2 name rows.

## Who depends on it
- `insertEvent`: `writeEvent` and `insertEvents` only. `writeEvent` is used by `jobs/src/enqueue.ts`, `server/src/auth/changes.ts`, `server/src/tenant-payments/prepare.ts` and `tools/kpi/payments-worker.ts`: unchanged.
- Readers by order: `processOutbox` (available_at, id), the dispatcher's claim (run_at, seq), restore count and swap (created_at, id). Ids and seq still go up in event order, and the times of one change were already equal (`now()`).

## Statements
| events | for events before | after |
|---|---|---|
| 1 | 2 | 2 |
| 2 to 500 | 2 each | 2 |
| 501 | 1,002 | 4 |
| 2,004 (the receipt of 1,000 lines) | 4,008 | 10 |

The receipt should fall from 4,141 to about 143 (calculated, not measured).

## Checked here
- tsc: db, jobs, records, permissions, server, server-admin green; `events.test.ts` type-checks on its own.
- biome on the changed code; static checks log-tables, db-access, imports, no-eval, markers, json-types, record-tables, frozen, contract: green.
- The real `write-path.ts` with a stand-in transaction: counts for 1, 2, 500, 501, 1000, 1001 and 2004 events, ids sorted and unique, pointers with the same ids, tenant bound, and only the audit insert sent when a last event is bad.
- The driver's array encoding for quotes, backslashes, the word NULL, empty text and null times.

## To run
- `packages/db/test/write-path/` , `packages/db/test/logs/`, `packages/db/test/contract/write-path.test.ts`, `packages/db/test/outbox/`, `packages/db/test/change-feed.test.ts`, `packages/db/test/tx-limit.test.ts`; also `pnpm test:logs-v2`
- `packages/jobs/test/`, `packages/server/test/webhooks/flood.test.ts`, `packages/server/test/webhooks/fanout.test.ts`, `packages/server/test/workflows/triggers.test.ts`
- On the T17O branch: the 1,000-line goods receipt.

Likeliest reds:
1. `events.test.ts`, first run of the new SQL: the order of `seq`, and how odd payloads read back.
2. `events.test.ts`, the comparison of statement totals, if something else sends a statement in the transaction after `apply`.
3. Tests of other files that count all pointers in the shared database: `events.test.ts` has up to about 1,000 there for a moment, and deletes its own after each case. The other way round, a dispatcher of another file that claims for all tenants could move `run_at` of these pointers; `pointers.test.ts` already has that exposure, with fewer rows.

## Not verified
- Anything against PostgreSQL, the time of the receipt included.
- Two different database errors in one change: another one than before may be reported first. The change is refused either way.
- The limit counts events, not bytes: 500 very large payloads now travel in one message.
- The independent review CLAUDE.md asks for when tenant isolation is touched: the rules are unchanged, but this is the insert path of tenant rows.
