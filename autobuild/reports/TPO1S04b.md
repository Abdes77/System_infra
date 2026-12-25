STATUS: DONE

Verify: exit 0

Full run on the finished work, with the machine to itself: `pnpm verify > .tmp/verify-TPO1S04b.log`, last lines `Tests 119542 passed | 63 skipped (119605)`, `verify: ok in 4596.6 s`, `exit 0`. It is the third run:
- The first ended with `exit 1`, a mistake of this step: `packages/server/test/isolation/definer-temp-types.test.ts`, 2 cases, because the two new isolation inputs named their type `int8` where the registry says `bigint`. Corrected in the inputs; the test was not touched. Log: `.tmp/verify-TPO1S04b-first.log`.
- The second was cut off after 8 minutes by a restart of the container. PostgreSQL recovered; the databases dumped without an error before the third.

Built: migration 5804 (`post_cost_limits`, `post_costs`, `platform.post_month`, `post_cost_begin`, `post_cost_end`), the Drizzle tables, the two methods of `platformApi()`, `post_costs` in `deleteTenant` and in `RESTORE_OUTSIDE`, and the entries the brief lists.

## Done when

All cases below are in `packages/db/test/post-costs.test.ts` (40 passed, `pnpm vitest run packages/db/test/post-costs.test.ts`) unless another file is named.

- Open begin of 60,000 of 100,000, a second one waits, null after a commit, an id after a rollback: "a second begin waits for the first and decides after its commit / rollback". The wait is read from `pg_stat_activity` (`wait_event_type` is `Lock`).
- 50 callers of 15,000 under 120,000: "50 callers of 15,000 at once under 120,000: exactly 8 ids", `used` 120,000. In the suite the 50 calls come over 20 connections that all wait for one lock before the first decides (the server has 100 connections and other files run beside it). With 50 real connections, by a script I then removed: 8 ids, 120,000. What is just left: "what is just left passes, one more does not; each purpose has its own".
- Begin, end with 0 or in full, begin again raises: "raises once the reservation is settled at 0 / 60". `picture`, null, `X` raise and leave no row: "a purpose outside the two, no id and an unknown tenant: no row". An id of A under B: "raises with another tenant, purpose or amount, and changes nothing".
- Only last month's row, staff's 0 open, begin waits, then null and this month's ceiling is 0: "staff set 0 while only the row of last month is there: a begin waits, then gets nothing" (as `erp_admin`).
- End one above the limit, the limit itself; 90 on 60: "end: null, below 0 and one above 1,000,000,000,000 change nothing; the limit itself passes", "a cost of 90 on a reservation of 60 adds 90 in all" (`excess_micro_usd` 30).
- End twice, two at once, B's id under A, over the new year: "works once: …", "two ends at once: …" (2 cases), "over the new year each cost stands in the month of its reservation".
- 40 pairs in opposite order: "40 pairs of begin and end in opposite order on two connections end in no deadlock", each pair in one transaction. Deleted tenant: "a tenant that used all of it is deleted: its rows are gone, the ceiling stays used"; with the real `deleteTenant`: `packages/server-admin/test/trials/lock-order.test.ts`, "a deletion that waits for the tenant holds no other row of it".
- Together with `packages/server/test/isolation/platform-api.test.ts`, 10 times: ten times `exit 0`, `Tests 793 passed (793)` (`.tmp/tpo1s04b-ten.log`). This was before the `int8` correction, which does not change what the calls send.
- `Pacific/Kiritimati` and `Etc/GMT+12`: "is the UTC month, with … as the zone of the session", at 2026-12-31T23:59:59.999Z and 2027-01-01T00:00:00Z.

Beyond the list: a begin that waits over midnight for each lock it can wait for counts in January with a time from after the wait (4 cases), and a 0 staff set in the last moment of December holds in January.

Do the tests catch a fault? I planted 13 in the functions of the test database, one at a time: no lock of the purpose in begin, or in end; no lock of the id; month not read again; plain comparison; no lock on the month's row; a settled id passes; `now()`; end in the month now; zone of the session; `rev` from 1; end for any tenant; no lock of the tenant. Each made 1 to 6 cases fail. The functions were then put back.

Scripts of my own, removed again: a connection killed between begin and commit (the one waiting got its id, `used` 60,000); 1,800 mixed calls on 12 connections with rollbacks and settlements (`used` never above the ceiling, and at the end equal to the sum of the ledger).

Changed frozen files: `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts` (the two names in `FUNCTIONS`, and in `CLIENT_ONLY`, the names for which `grantees` answers `erp_client`: five, were three) and `/home/user/System_infra/docs/contracts/tenancy.md` (two rows in section 3; clause 1.7 unchanged). Record lines from `pnpm contract:record` are in `docs/DECISIONS.md`; `tools/contract-frozen.json` was rebuilt by it. `pnpm check` exits 0.

Deviations: `post_cost_begin` takes one lock more than the brief's order: an advisory lock on the id, after the purpose's lock and before the month is read. Two calls with one id for two purposes hold two different purpose locks; without it the second waits inside its insert and, when the first is undone, stores a month and time from before the wait.
Deviations: the brief asks for the month both before the lock of the month's row and after the last lock. `post_cost_begin` reads it before, reads it again after its last wait, and starts again when it changed.
Deviations: an end that finds no row of its month in `post_cost_limits` raises P0002 and settles nothing. The brief does not name the case; only a change by hand, or the lock of another test file, can cause it.
Deviations: both tables have checks the brief does not list (purpose, first day of the month, limits of the amounts below 2^53, cost and `ended_at` together, `excess_micro_usd` equal to what the cost was above the reservation).

Skipped: none

Searched for existing code (rule 14): not applicable, the step is platform-specific.

Open points: both functions must run alone, never inside a longer transaction: one that reserves for both purposes could stand in a ring with another that does it the other way round. TPO1S11 already says so.
Open points: SQL run as `erp_client` can use up the ceiling with false reservations, or settle its own at 0 (CF-TPO1-4 and CF-TPO1-5 of `docs/THREAT_MODEL.md`).
Open points: tests are not type-checked, so a wrong type name in `packages/server/test/isolation-inputs/platform-api.ts` shows only in `definer-temp-types.test.ts`; later steps that add a function should run that file too.
For Fable: the lock order of `packages/db/migrations/platform/5804_post_costs.sql`: tenant, purpose, id, month's row, ledger row. Please confirm that the lock of the id stands in no ring with `deleteTenant`, staff's change or `post_expiry_put`.
For Fable: the loop in `post_cost_begin` that starts again when the month changed in a wait.
For the live check: none
Plan changes needed: none
