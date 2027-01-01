# Review of TWS1S03b

Verify: exit 0 in 2440 s

Two problems found and repaired, each with a case that is red without the repair. The path of a process that does not call `setDbLimits` was not changed. One full `pnpm verify` on the final code: 1856 test files and 76,303 tests passed, 0 failed, 50 skipped (`.tmp/verify-TWS1S03b-review.out`); the checksum of the diff of `packages` and `docs` was the same before and after it. No frozen contract file was changed, by the step or by this review.

## Found and repaired

1. **High for the website server: one tenant database that does not answer stopped every other tenant.** The connections are shared, but opening one had the driver's 30 s. Two transactions on a database that accepts and stays silent held both places outer transactions may have. Tried with 3 connections and 2 s: four reads of another tenant, one after the other, each failed as "busy" after 2 s, and the two stuck ones ended after 30 s. Before this step each database had its own pool, so only its own tenants felt it.
   Now a connection to a tenant database has `statementMs` to open in a process with both `tenantConnections` and `statementMs` (`sharingPool` in `packages/db/src/tenant-db.ts`; a setting of the driver, not a start parameter). Same trial: the stuck ones end after 2.0 s, the first other read succeeds after 1.9 s, the next ones in 3 to 4 ms. New case: "a tenant database that does not answer gives its connections back within the limit". One line added to `docs/DECISIONS.md`.
2. **Low: a chain in memory that never ended.** Each transaction remembered the one it was started in, also when that one had long ended. Work that starts its own successor from inside would have kept all of them, and counted through them every time. `packages/db/src/db-limits.ts` now remembers only one that still has its connection. New assertion `chain: 1` in the case with stand-in connections (21 without the repair).

## Left as it is

- **For S08b and S11b: a dead database still costs.** While requests for it keep coming, each holds one of two places for up to 2 s. The repair shortens the stop; it does not remove it. Worth measuring in S11b with one silent database among many.
- **For S08b: a database that needs more than 2 s to wake** now answers the first visitor with "try again" (503) instead of making him wait. Platform calls already had this limit.
- `isolation-probe.ts` calls the pool as a template tag (`rowsVisible`), which the stand-in pool cannot do; it would throw in a process with `tenantConnections`. No such process runs it, and the file is outside the step.
- The snapshot pools are not under the cap, as the builder says. I did not check whether the site app will reach them; it does not exist yet.
- The first use of a database with a sealed credential takes a place twice (`select 1`, then the transaction), so it can wait twice 2 s.
- The two waits the builder names, which end only by the 2 s, are real by reading. I did not reproduce them.

## What I ran

- `packages/db/test/db-limits.test.ts` as delivered: 9 of 9. With the repairs: 10 of 10. With the new cases on the old code: exactly the two new expectations red.
- A trial of my own, removed afterwards, run twice on the delivered code and twice on the repaired one: 700 pieces of work each, on five tenant pools and the platform, 3 and 2 connections, statements limited to 200 ms. Mixed at random: reads, nested reads across tenants, statements that end around their cancel, failing statements, killed backends, refused passwords, platform transactions past the limit, and all pools ended eleven times meanwhile. Each time: at most 3 tenant and 2 platform connections in `pg_stat_activity`, no tenant and no time limit left on a connection given on, no statement hit by another's cancel, no unhandled rejection, and all connections usable at the end.
- The silent database of finding 1, before and after.
- Both test lists of the brief together with `db-limits.test.ts`: 36 files, 1832 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The first `check` was red (`env-example`) because of a line in my new case, which named one database's variable outright; it now builds the name from the database id, as the test beside it does. No check was touched.

## What I read

- The brief, Q45.112, the whole diff, the builder's report.
- `tenant-db.ts` from the pools to `transactionOn` and `purgeTenantData`; `platform-api.ts` (pool, ping, `authDb`, the hand-off question); `tenant-work.ts`, `connection-failure.ts`, `restore.ts`; the parts of `change-feed.ts`, `logs-switch.ts`, `dated-parts.ts` and `isolation-probe.ts` that take a pool.
- In the driver `postgres` 4.2.0: `pool.js`, and in `index.js`, `connection.js` and `startup.js` the parts on `reserve`, `begin`, cancelling, closing and connecting.
- **The path without a call**, compared with the state before: same driver options, sizes, statements and errors. What is new is a test of a value, a flag set when a pool is made, and one more function call around a statement.
- **Callers of each new function**: `setDbLimits` has none outside tests yet; `onOneConnection` and `heldTransaction` are reached only when limits are set; `connectionPlaces` only through `sharingPool`; `oneStatement` from `tenantStatement`, the two proofs of a sealed pool and `reportingStatement`; `tenantWorkWaitMs` from both waits.
- **Deadlock**: outer transactions leave one connection free in the process and in each database, an inner one waits only for inner ones or for a connection that is closing, and one inside an inner one never waits. I found no circle among the connections.
- **Given back**: every way out of `begin`, `reserve` and `ready` releases once, also after an error, a cancelled wait, a refused password and a pool that ended meanwhile.
- `THIRD_PARTY.md` needs no row: nothing was copied and no package was added.
