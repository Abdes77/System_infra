STATUS: DONE

Verify: exit 0 in 2480 s

One full `pnpm verify`, run once to its end on the final code (24 December, about 06:54 to 07:36 UTC): 1856 test files and 76,302 tests passed, 0 failed, 50 skipped. Log: `.tmp/verify-TWS1S03b.out`. Checksums of the diff and the new files are the same before and after it. Before it `erp_test` was dropped and rebuilt and `page-data-settings.test.tsx` run by itself (12 of 12), as ordered.

## Done when

1. `packages/db/test/db-limits.test.ts`: `Tests 9 passed (9)`, by itself (through `npx vitest run`) and again in the full verify. Each case starts a process of its own; the test counts that process's connections in `pg_stat_activity` as superuser, in a loop, while it runs.
   - 60 transactions at once over three databases, then 40 more calls over five pools and the platform: all end, the tenant connections peak at exactly 3, the platform's at 2 or fewer. The count goes on half a second after the last one, so idle ones are in it.
   - three outer transactions that each open an inner one of the same tenant and one of another tenant: all end. One inside an inner one with no connection free: a plain error in under 500 ms; the two around it go on. With a connection free it runs. With `tenantConnections: 1` an inner one is refused at once.
   - a statement of 5 s ends after 2 s: tenant transaction (`57014`), single tenant statement, platform statement, platform transaction. The next statement runs on the same backend (same pid) on both databases. 60 platform statements that end around the moment of their cancel (limit 100 ms, one connection): none of the statements after them was cancelled.
   - a second call, wrong values, a call after the first connection, and a second call through another copy of the module: `TypeError`.
   - without a call: 10, 3, 2 and 4 connections counted at the server, `statement_timeout` 10 s.
   - besides the brief: order of arrival; "busy" after the wait; pools ended while five transactions wait; `TENANT_POOL_MAX=1`; a refused password, an error of the caller, a failed statement and a killed backend, four rounds each, after which both connections are there and no tenant is set; 400 random nested pieces of work on stand-in connections that are slow to close, with pools ended meanwhile.
2. `pnpm test packages/db/test/write-path … tenant-work-key.test.ts` (the brief's list): `Test Files 11 passed (11)`, `Tests 86 passed (86)`.
3. `pnpm test packages/db/test/registry … reporting.test.ts` (the brief's list): `Test Files 24 passed (24)`, `Tests 1736 passed (1736)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The first `check` was red (`no-eval`, `env-example`) because of two lines in my test's child file; both were rewritten, no check was touched.
5. `docs/DECISIONS.md` has the brief's line and five more, each beginning `- TWS1S03b: `.

Broken on purpose, one at a time, and restored:

- the driver's own types connection allowed: 5 connections instead of 3, caught by the 60 transactions.
- the next connection opened before the last has closed: **not** caught by the count at the server (the overlap is too short to be seen), caught by the case with stand-in connections (10 instead of 3).
- the last connection not kept for inner transactions: two cases red.

One red run while building: the random case took two outer connections of the same two-connection pool, where the second rightly waits for the first. The case was wrong and now takes two large pools.

Deviations:

- **Slots, not shares of a pool.** Under `tenantConnections` a database's pool is a stand-in without a connection of its own; the process has that many slots, each with a driver's pool of one. A slot changes database only once its old connection has closed. The kinds' sizes (10, 3, 2) still hold below the cap.
- **The last connection of a database of three or two is kept for inner transactions too**, not only the last of the process; two outer ones on a database of two would otherwise wait for each other's inner ones.
- **What is "inner"** is read from who holds a connection around the call, not from `placeHolder`, which is null for another tenant. One inside an inner one takes a free connection and never waits; the brief only names the case where none is free.
- **One statement more per opened connection**, only in a process that called the setter: the driver reads its types on the connection it has. Otherwise it opens a further one for that.
- **The sealed pool's first `select 1` is not shared between callers** in such a process: an inner one could else wait behind an outer one's proof.
- **`statementMs` also ends single tenant statements outside a transaction** (change feed, `select 1`), and shortens `pingDb` when it is below 5 s.
- Files outside "Owns": `packages/db/src/tenant-work.ts` (a getter for the wait, so both waits are the same number) and `packages/db/test/db-limits.child.ts` (the process under test).

Not covered, for the reviewer:

- The two calls of the restore stage (`restore.ts`, admin role) have no time limit, as before. A read on the reporting copy keeps its own 30 s. The snapshot pools (`snapshot.ts`) are not counted under the cap. I expect the site app to use none of the three; that was not checked.
- If a network failure cuts a connection, the server may still count it until it notices; the process opens the next one meanwhile. This was not tested.
- A platform write that passes the limit answers 503 "try again" although it may just have been done. The brief asks for this error; inside a transaction it stays an internal error.
- Two waits can still meet and end only by the 2 s, as "busy": an inner transaction that waits for a place of another tenant's own cap (`db.concurrent`) held by an outer one in line, and an inner one that awaits a load another request started and that is itself in line.

Skipped: none.

Used: `postgres` 4.2.0, installed (its `reserve`, `cancel`, `end`, `eager_types`); `TenantBusyError` and the wait of `tenant-work.ts`; `AsyncLocalStorage`; the race of `pingDb` as the pattern; `createScratch` of the registry tests. No package was added or copied and nothing was searched for: this is the platform's own connection handling.

For the chain session:

- **S08b** calls `setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 })` before anything touches a database. Making a pool already counts as the first connection; `assertSafeDbRole` does not.
- With three connections, two outer transactions run at once and the others wait up to 2 s, then fail with `TenantBusyError`. S11b should measure many databases at once: with more than three in use, a change of database costs a new connection.
- In the site app no transaction may be opened inside an inner one: with both others busy it fails at once.
- This step touches the path to every tenant's data and needs the independent review of `CLAUDE.md` before it ships.
