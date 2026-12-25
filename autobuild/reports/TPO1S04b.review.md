# Review of TPO1S04b · The ceiling of costs in the database (5804)

No changes needed.

Verify: not run, `pnpm vitest run packages/db/test/post-costs.test.ts packages/db/test/post-platform.test.ts packages/db/test/contract packages/server-admin/test/trials/lock-order.test.ts packages/server-admin/test/restore/outside.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/platform-api.test.ts` (14 files, 2,414 tests passed) and `pnpm check` (ok)

I changed no code. The builder's log `.tmp/verify-TPO1S04b.log` is there and ends with `verify: ok in 4596.6 s`, `exit 0`.

## Which run counts

At 16:44 UTC another agent applied migrations of `main` to the shared test databases by mistake, and the orchestrator rebuilt them. **Only my runs from 16:48 UTC on count**: the suites above (16:48:50 to 16:50:17, log `.tmp/rev-TPO1S04b-suites.log`) and my own script right after them. `pnpm db:setup` ran before both. The databases were empty then; the migrations the test setup applied are exactly the files of this tree, none more and none missing. Everything I ran on a database before that is not used here. `pnpm check` ran from 16:43 on; it is not one of the database tests.

I did not repeat the item "10 times together" of "Done when": it rests on the builder's log `.tmp/tpo1s04b-ten.log`. The two files passed together once in my run.

## What I checked

Attempts to pass the ceiling, with a script of my own on `erp_test` as `erp_client`, removed again:

- **50 real connections at once**, 15,000 each under 120,000: 8 ids, `used` 120,000. (The builder's test in the suite uses 20 connections for its 50 calls and says so.)
- **A month that lasts 150 ms** (`post_month` replaced for the run, then put back and compared), 14 connections for 20 s, begins and ends, a third of the begins in a transaction that is committed or rolled back, and a connection killed again and again between begin and commit: 940 bookings, 1,302 refusals, 87 real kills, 136 months. No month above its ceiling of 1,000 (highest 999), in every month `used` equals the sum of the ledger, no row of a killed call is left, no error and no deadlock.
- **A tenant deleted beside 8 callers**: `used` is exactly what was booked, no ledger row is left, each later call gets `TENANT_NOT_FOUND`.
- **The same call again in the next month** (no test of the suite has it): the same id, counted once, in the month of the reservation; the new month stays at 0.

By reading:

- **Locks**: tenant, purpose, id, month's row, ledger row, in begin; the same without the id in end. An end never takes the lock of an id, and whoever waits for that lock holds nothing an end or a begin of the other purpose needs, so I found no ring for one call per transaction. The deletion takes the tenant first and never a lock of a purpose.
- **After a wait**: each statement takes a new snapshot (read committed, as `platformApi()` calls it); month and `at` are read after the last wait, `ended_at` too. The loop ends, since it goes round only when the month changed.
- **`is not true`** refuses a missing row, null and 0. `used` falls only by an end, by at most what its reservation added.
- **Rights**: `erp_client` alone may call the two functions, nobody `post_month`, `erp_client` has no right on the tables. No answer holds an amount.
- **Lists**: every list TPO1S04 extended has its entry, `NOT_COMPARED` has none; the row planted in the isolation world is settled and of 2020-01. The rows `CF-TPO1-4` and `-5` say what is true, the weak sides included.
- **Tests**: they wait for real locks (`pg_blocking_pids`), assert the sums and the rows, and mock nothing but the month in one transaction that is undone. Every item of "Done when" has its case.
- **Deviations** of the builder (the lock of the id, the month read again, P0002 without the month's row, more checks on the tables): right, each with its reason.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen and forbidden files

Changed frozen contract files, all by the builder, none by me:

- `/home/user/System_infra/packages/db/test/contract/platform-api.test.ts`: accepted. `FUNCTIONS` and `CLIENT_ONLY` have two names more, `post_cost_begin` and `post_cost_end`; every other name is judged as before. Narrower, not looser.
- `/home/user/System_infra/docs/contracts/tenancy.md`: accepted. Two rows in section 3, which say what the functions do and end with "`EXECUTE`: `erp_client` only."; clause 1.7 is unchanged.

Both have their record line in `docs/DECISIONS.md`; the hashes there and in `tools/contract-frozen.json` are those of the files. None of the paths the builder was not allowed to change was changed, by the builder or by me.

Open points: TPO1S09b's plant `no-lock` speaks of "its two locks (the purpose's and the month's row)"; `post_cost_begin` now has a third, on the id. The plant still works when only the two are taken out, since calls with different ids do not meet at the third.
Open points: an end that raises P0002 (the month's row was removed by hand) comes to the caller as a plain database error, not as a `PlatformApiError`; TPO1S11 has to treat every error of an end as "stays booked in full", not only `TENANT_NOT_FOUND`.
For Fable: the lock of the id in `packages/db/migrations/platform/5804_post_costs.sql`, together with staff's change as TPO1S10 will have written it: I found no ring with what exists today.
For Fable: that no caller of TPO1S11 runs begin or end inside a longer transaction, or in one of a higher isolation level than read committed: the reasoning on "after the wait" holds for read committed only.
