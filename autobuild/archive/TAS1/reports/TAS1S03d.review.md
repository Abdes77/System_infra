# TAS1S03d · review

Two problems found and fixed. No MUST. No frozen contract file changed.

## Changed

1. **SHOULD, error handling** (`packages/server/src/jobs/assistant-turns-expire.ts`). In the daily form every error of one end counted as a bad row, also `TenantBusyError` and a database that is away. Then each of up to 500 good turns was logged as `assistant.turn_not_ended`, and the run counted as done, so they waited for the next day. Now an error that `reasonOf` calls `busy` leaves the run: the runner queues it again (`TenantBusyError`, no attempt used) or repeats it. `endLeft` stops for the same reason. What the run had already ended is deleted by the next one. New test: "no room in the database: the run is tried again, and no turn is put off to the next day"; it is red without the fix.
2. **SHOULD, a test that depends on the clock** (`packages/server/test/assistant/turn-expire.test.ts`, the 200 rounds). It wants each of the job, the end and the cancel to come first at least once. I counted: the job's end came first in 17 of 200 rounds, and in 8 with six busy loops beside it, so a slower machine could turn it red without a fault. In 20 rounds the job now has a head start of 150 ms, and in 20 others the end has. All assertions are as they were.

## Checked, nothing to change

- **What the job could do that the user may not**: it writes the digest that stands in the turn, never one of its own. After a change of role the conversation closes as it is opened, and shows the saved card alone. The title is the user's own question, as for every closed conversation.
- **Rows that come back every day**: only a turn whose end fails, on purpose, logged by its id. 500 of them in one workspace hold back those behind them (in DECISIONS). `again` needs a deletion, so there is no endless loop.
- **Locks**: no transaction is open around `endTurn`; the deletion locks turn before proposal, and asks `owesEnd` in a statement of its own after the locks. A held proposal keeps its turn whole.
- **The form for one turn**: `leftAlone` and `lockLeft` use the same conditions, so it cannot ask for another run for ever; it ends at the latest after the turn's day.
- **Tenant boundary**: every statement names the tenant; the isolation case has its control (`produced`).
- **Export**: `conversation_id is null` is never null, so `not (...)` loses no other row. `ai_proposals` is `keep` in a workspace's restore, so none come back without their turn.
- **No second implementation**: `endTurn`, `lockLeft`, `owesEnd`, `leftEnd` and the queue of `@erp/jobs` are used.

## Runs, on the final code

- `turn-expire`, `jobs/accounts`, `isolation/jobs` and `export-delete` in one run: 158 passed, 1 failed. The three files of `packages/server` passed.
- The failure is "refuses to export or delete a tenant another region serves", `export-delete.test.ts`, a time-out at 5 s. **It is not caused by this step**: with that test file as it was before the step it timed out in one of two runs and took 4,963 ms in the other. It is red on this machine about as often as not. I did not raise its limit; it may turn GitHub's run red.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- Not run: the full `pnpm verify` (order 1031) and `pnpm kpi:k1 --gate`; for the gate I rely on the builder's run and on `isolation/jobs`, which passed here.
