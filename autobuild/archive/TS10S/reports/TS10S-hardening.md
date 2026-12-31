# TS10S: security and reliability reading (steps 01 to 05)

Read on 24 December 2026 at `ceffda480`. Everything here is read, not run: no test, server or database was used.
The only programs run were two throwaway node lines on library code (the date parser of the `postgres` driver, zod number
bounds). The store and the handlers do not exist yet, so section 2 is about what they must do, section 3 about code that is there.
One grep also touched the TS10B worktree (`../ts10b`); nothing below rests on it.
Paths are relative to `/tmp/claude-0/s/470935432419/scratchpad/ts10s`. "Brief 04" is `autobuild/steps/TS10SS04.md`, and so on.

## 1. Already covered by the briefs or by tests that exist

- Permission of each of the seven procedures for owner, support, read-only, manage-only, neither, no session: brief 06; support and no permission: brief 05.
- Client-app session (a support sign-in included) refused by the admin API: `packages/server-admin/test/boundary/sessions.test.ts:66-80`.
- Every state and "no row" against every request, unchanged row after a refusal: brief 04 "store: every state against every request".
- Two `prepare` at once; `confirm`, `cancel`, `retry` waiting for a report that commits or rolls back: brief 04 "two requests at once".
- Request time later than the report it waited for (`clock_timestamp()`, never `excluded`): brief 04 "prepare waits for a report ...".
- A report never writes a request column and the reverse: brief 04; `packages/db/test/platform/record-type-moves.test.ts`.
- Paging with equal and microsecond times, pages of 1, 7 and 200, with and without filters: brief 04.
- 10,000 rows within 200 ms, and at most 201 rows on the outer side of the name join: brief 04 (both files), brief 05 (slow file).
- Malformed cursor, impossible date, year 0000, wrong ids inside it: `packages/server-admin/test/record-type-moves/rules.test.ts`.
- Bad limit, state, id, cursor through the API: brief 05 "list: refuses ..." (exact inputs are not named, see 2.7).
- `last_error`: only a code of 40 characters and two UUIDs reach staff, else `unknown`: `rules.test.ts` "last_error passes a code and ids only"; refused on entry by 3300.
- One audit row per success, none after a refusal, change taken back when the audit write fails: brief 05.
- NUL and lone surrogates in unknown input fields, multipart bodies: `test/boundary/audit.test.ts:138, 243, 295`. The audit and oRPC read the same body: compared in the library code, no difference found that changes `tenantId`, `typeId` or a setting.
- `prepare` for an unknown tenant is `NOT_FOUND`: briefs 04 and 05.
- No tenant database is opened: brief 05.
- `erp_client` has nothing on either table (42501, also by column): `packages/server/test/isolation/record-type-moves.test.ts:413, 434`. `erp_admin` may read and write both: brief 04. `erp_dispatch` has nothing outside the queue: `dispatch-role.test.ts`.
- Bounds of the settings in the schema and in the table: briefs 04 and 05.
- Checked and found harmless: counts up to 9223372036854775807 (rounded as a number, accepted by the output schema); times before year 1 or after 9999 (the driver parses them); duplicate values in `states`; `-0`.

## 2. Missing cases worth a test (most serious first)

### 2.1 A held row must not take the staff API down (step 05)
- Why: the admin platform pool has 4 connections (`packages/db/src/platform-api.ts:152`) for sessions, role reads and every handler. Platform statements have no `lock_timeout` or `statement_timeout`. Brief 04 makes requests wait for a report and names no limit.
- Sequence: on a second connection `begin`, `record_type_move_report` for the row in `ready`, no commit. Send 5 `recordTypeMoves.confirm` for it at once, then `recordTypeMoves.list`.
- Expected: each `confirm` ends with 500 within about 3 s of getting its connection (the fifth waits for one first), row unchanged, no audit row; `list` answers 200 as soon as they have ended. After the holder's rollback a new `confirm` is 200.
- Convention: `platform-api.ts:105-111` (3,000 ms, "must not keep the few connections of the pool, which serves every request"), `src/auth/managers.ts:74-79`, test `test/support/start-lock.test.ts:309-331` (500).
- Needs: `set local lock_timeout` first in the transaction of the five changes. Same for `settingsSet` (hold the settings row). Outside a transaction `set local` does nothing.

### 2.2 More changes at once than the pool has connections (step 05)
- Sequence: 8 `prepare` at once for 8 new types, then 8 `confirm` for 8 rows in `ready`.
- Expected: 16 times 200, 16 audit rows, within the normal test time. A handler that calls `context.audit.record()` without `tx` inside its transaction hangs for ever here; the briefs' two at once does not show it.
- From: brief 05 "Interfaces" (`context.audit.record(tx, ...)`); `platform-api.ts:152`.

### 2.3 The platform database fails (step 05)
- (a) Closed port before the call: `list` and `confirm` answer 503 `SERVICE_UNAVAILABLE`, `retry-after: 60`, no host or SQL in the body. Pattern: `test/gate/service-unavailable.test.ts:69-79`.
- (b) `fencingRelay('admin', t => t.includes('record_type_moves'))`: `list` answers 503 (outside a transaction); `confirm` answers 500, never 503 (inside a started one), row unchanged, no audit row. From: `packages/db/src/connection-failure.ts:10-16`.

### 2.4 `cancel` and `confirm` both waiting for the job (step 04)
- Sequence: row in `ready`; `cancel`; then `confirm` by another staff member before the job reports. Also the other order.
- Expected by design 4.2: both succeed, since `state` is still `ready`. The row then holds both times, the later request with the later time, and `record_type_moves_for` returns both.
- Why: design 2.13 (line 415) does not say which wins, and the item shows `confirmedAt` but no pending cancel (design 4.2), so the second person cannot see the first one's request. A type someone cancelled could be switched.
- Needs a `- TS10SS04, interface for TS10B:` line: the later of the two counts. Showing the pending cancel is a contract change: for the owner of the design, not for the review.

### 2.5 The tenant is deleted while a request waits (step 04)
- Sequence: second connection `begin; delete from platform.tenants where id = T`, not committed. (a) `prepare` of a new type of T; (b) `prepare` of a type of T with a row in `cancelled`; (c) `confirm` of a type of T in `ready`. All seen waiting, then commit.
- Expected: (a) and (b) `UnknownTenantError`, no row left; (c) `MoveStateError`. After a rollback instead: all three succeed.
- From: brief 04 (23503 is `UnknownTenantError`, no row is `MoveStateError`); foreign key in 3300 line 15. (b) takes another path than (a): the conflicting row disappears and the insert is tried again.

### 2.6 A closed tenant (step 04, then the handler in 05)
- Input: `prepare` and `confirm` for a tenant with `status = 'closed'`.
- Expected: not decided. As briefed both answer 200, because only the foreign key is checked. But jobs skip closed tenants (`packages/jobs/src/run.ts:317`, `schedules.ts:78`), so the row stays in `requested` for ever.
- Convention: `support.start` answers `NOT_FOUND` for a closed tenant (`src/procedures/support.ts:81-86`). Either refuse the same way, with the condition inside the write, or pin 200 with a DECISIONS line.

### 2.7 Empty strings are refused, not treated as absent (step 05)
- Input: `list` with `{ cursor: '' }`; with `{ tenantId: '' }`; with `{ tenantId: '<uuid>\n' }` and `'\u0000'`.
- Expected: 422 with exactly `[{ path: 'cursor', code: 'invalid_cursor' }]` or `[{ path: 'tenantId', code: 'invalid_id' }]`; never page 1 of all tenants.
- From: brief 05 "Interfaces"; `src/procedures/fleet.ts:192-196` tests `=== undefined`. `src/fleet/alerts.ts:539`, which brief 04 gives as the model, tests truthiness and takes `''` as no cursor.

### 2.8 Upper-case ids (step 05)
- Input: `prepare` with `tenantId` and `typeId` in upper case, then `cancel` in lower case.
- Expected: 200 twice, one row, answers with lower-case ids, and both audit rows found under `target = 'tenant:<lower case>'`.
- Why: the UUID pattern accepts both cases, but `targetOf` copies the text as sent (`src/audit.ts`, `tenant:${i.tenantId}`), so the first row is missed by a search on the target.
- Convention: `src/staff-rules.ts:62-65` ("Letter case does not count"). Fix in the handler: `record(tx, { target: 'tenant:' + item.tenantId })`.

### 2.9 A confirmation of an earlier round (step 04)
- Sequence: row in `reverted` with `confirmed_at` T1; `prepare`; a report sets `ready`.
- Expected by brief 04: `confirmed_at` is still T1, earlier than `requested_at`, and nothing counts as confirmed. Assert `confirmedAt < requestedAt` in the item and in `record_type_moves_for`, and say in DECISIONS that TS10B and the page (TUI20) compare the two.

### 2.10 Reading while a report is open (step 04)
- Sequence: open transaction with a report on a row; `listMoves` and `readMoveSettings`.
- Expected: both answer at once with the state before the report (no `for update` or `for share` in a read).

### 2.11 The settings row is missing (step 05)
- Sequence: in the scratch database delete the row, then `settings` and `settingsSet`.
- Expected: 500 for both, no audit row, no row made up. Today's `moveSettingsOf(undefined)` throws; the check that a row came back must be inside the transaction, else the audit row commits without a change.

### 2.12 Size of the platform (step 04, `store.slow.test.ts`)
- Data: 5,000 tenants with 2 rows each, not 20 tenants with 500. Also a `states` filter with 11 states, and one tenant.
- Expected: the median of each at most 200 ms (Q33.21). With 20 tenants the name join costs nothing in any plan.

## 3. Suspected faults in code that exists today (read, not run)

### 3.1 The table cap counts rows that have no table, and forgets tables that exist (3300, TS10A)
- Where: `packages/db/migrations/platform/3300_record_type_moves.sql:237-243`, `tablesInDatabase` counts `cancelled` rows and leaves out `requested`, `flagged`, `planned`.
- Too high: a staff request the job refuses (`too_small`, `unknown_type`) must end in `cancelled` (brief 04, interface for TS10B), and so must a cancelled `requested` row. Neither has a table, and no procedure removes the row. 200 of them on one database reach the default cap, and every tenant of that database then waits with `table_cap`.
- Too low: `prepare` of a `cancelled` or `reverted` type that has a table moves it to `requested`, which is not counted, so the cap can be passed.
- Test: tenant T; `prepare` type X; report X `cancelled` with `{ code: 'unknown_type' }`; `record_type_moves_for(T).tablesInDatabase` should be 0, today 1. Then a row in `reverted` counts 1; after `prepare` it should still be 1, today 0.
- Note: TS10A's test pins the list of states (`record-type-moves.test.ts:41`). The repair needs a fact the row does not hold (does a table exist), so it is a new additive migration or a rule in TS10B, not a change in this track. TS10SS04 should write it in its interface line.

### 3.2 503 "try again" after a change that is committed (`src/app.ts:537` with `:312`)
- After a success the app writes the audit row again on a new connection. If the database refuses that connection, the error reaches `onError` unmarked and the answer is 503 with `retry-after`, although change and audit row are committed. `connection-failure.ts:10-12` says this must never happen.
- For this track: a repeated `prepare` then answers `invalid_state`; a repeated `confirm` leaves a second audit row. It holds for every staff change that records inside its transaction.
- Test (step 05): `adminTestApp({ audit })` whose writer calls `staffAudit` when it gets a connection and throws `Object.assign(new Error('x'), { code: 'ECONNREFUSED', syscall: 'connect' })` when it gets none; `prepare`. Row and audit row are there; the status should not be 503, today it should be. The repair is in shared code: report it, do not repair it in this step.

### 3.3 Two reports of one tenant can deadlock (3300 line 197)
- The upsert takes its rows in the order of the array. Two reports with the same two types in opposite order can end with 40P01 for one job. Staff requests lock one row and are not part of it.
- Test: two connections, 50 shared types in opposite order, repeated until one fails; or read it as fixed once the select has `order by`. Belongs to TS10A or TS10B.

### 3.4 Audit order can differ from the order of the changes (`0002_platform_tables.sql:171`)
- `staff_audit.at` is `now()`, the start of the transaction. Two `settingsSet` at once: one that began first but writes last looks older in the log. The window is short unless something stalls between `begin` and the write. The log then names the wrong last change; `updated_at` with `now()` (brief 04) has the same fault.
- Test (step 04 for `updated_at`, 05 for the audit row): transaction A runs `select 1`; B writes the settings and commits; A writes and commits. The newest audit row should hold the values that are stored, and `updated_at` should be later than B's. The limit of 2.1 keeps the gap to about 3 s. `clock_timestamp()` in `writeMoveSettings` repairs the settings row; the audit column is shared code.

## Outside the track, one line each

- A changed or removed staff permission stays in force up to 30 s per process (`src/staff-roles.ts`); only `support.start` reads it fresh.
- An audit row keeps every unknown top-level field of a body of up to 2 MB (`src/audit.ts`, `summarizeInput` limits each value, not their number).
- `record_type_moves_for` counts over all move rows of the platform at each call; with 5,000 tenants every 10 minutes that is 5,000 scans of 10,000 rows. Measure in TS10B.
- `alerts.list` takes an empty cursor as no cursor (`src/fleet/alerts.ts:539`).
