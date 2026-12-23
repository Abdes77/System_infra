# TWS1S03b · A process can be held to a few database connections

## Outcome

A process that asks for it never holds more than the connections it was given, over all databases together, and no statement runs longer than its limit on either database. The website server will ask for five connections and two seconds (S08b). Every other app behaves exactly as before.

## Read

- autobuild/SPEC.md, Q45.112
- packages/db/src/tenant-db.ts lines 66 to 330 (sizes, limits, pools) and 540 to 1080 (`placeHolder`, `inTenantTransaction`, the settings of a transaction); packages/db/src/tenant-work.ts (the queue of places, the pattern); packages/db/src/platform-api.ts (`poolOf`, and the race with its cancel in `pingDb`)
- docs/contracts/tenancy.md 4.1; packages/db/test/write-path/exports.test.ts lines 1 to 60; packages/db/test/held-conn.test.ts, ping-cancel.test.ts, tenant-work.test.ts (test style)

## Owns

- packages/db/src/db-limits.ts (new), tenant-db.ts, platform-api.ts, index.ts
- packages/db/test/db-limits.test.ts (new); packages/db/test/write-path/exports.test.ts: one entry, `setDbLimits`, with its reason
- docs/DECISIONS.md (end)

## Do not change

apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"; docs/contracts/tenancy.md and the tests in packages/db/test/contract (nothing they say changes)

## Interfaces

```ts
export interface DbLimits { tenantConnections?: number; platformConnections?: number; statementMs?: number }  // whole numbers from 1
export function setDbLimits(limits: DbLimits): void;   // once, before the first connection of the process; later or twice: TypeError
```

1. **Not called: nothing changes.** Pool sizes (10, 3, 2 by kind, 4 for the platform), waits, limits, errors, the number of statements: as today. The new code is one test of a value away.
2. **`tenantConnections`** caps the **open** connections of all tenant pools of the process together, the idle ones too: an idle connection counts at the server like a busy one. A pool that once served two at a time may hold two. When a transaction needs a connection to another database and the cap is reached, idle pools are ended first, the longest unused first; when none is idle it waits in the order of arrival, at most as long as a tenant's place does (`TENANT_WORK_WAIT_MS`), then fails with an error the callers already know as "try again". The first connection of a sealed pool (`provenPool`, `select 1`) counts as well. The short-lived connections of `assertSafeDbRole` at the start do not: they are closed before the app serves anybody.
3. **A transaction opened inside another one** uses a connection of its own while the outer keeps its. With the cap full of outer ones that wait for inner ones, nothing would ever end. So an inner transaction (`placeHolder` says so) never waits in the line of the outer ones: outer ones get at most the cap less one, the last connection is kept for inner ones; one that is opened inside an inner one while that last connection is held by its own parent fails at once with a plain error and does not wait. With `tenantConnections: 1` inner transactions are refused at once. Another way that keeps the three promises (never above the cap, no deadlock, no change for others) is as good; say it in the report.
4. **`platformConnections`** is the `max` of the platform's pool.
5. **`statementMs`** is the default in the place of the 10 s; `TENANT_STATEMENT_TIMEOUT_MS` still wins; the migrator has none. On the platform's calls the limit is a race with a cancel as in `pingDb`: the connection goes back only when the cancel was served. Never a start parameter: a connection pooler refuses it. The error is one the callers treat like a database that does not answer.
6. A state of the process, kept as tenant-work.ts keeps its own (`Symbol.for` on `globalThis`), so that a second copy of the package shares it. Tests start child processes, since the setter works once.

## Done when

- `pnpm test packages/db/test/db-limits.test.ts` passes, counting in `pg_stat_activity` and not in the driver: 60 transactions at once over three databases never hold more than 3 connections, idle ones included, and all end; three outer transactions that each open an inner one, also for another tenant, end; an inner one in an inner one is refused at once; a statement of 5 s ends after 2 s on both databases and the next statement on that connection is not hit by the late cancel; a second call, and one after the first connection, throw; without a call the sizes are 10, 3, 2 and 4.
- `pnpm test packages/db/test/write-path packages/db/test/security/F-10-statement-timeout.test.ts packages/db/test/tx-limit.test.ts packages/db/test/ping.test.ts packages/db/test/ping-cancel.test.ts packages/db/test/held-conn.test.ts packages/db/test/tenant-work.test.ts packages/db/test/tenant-work-key.test.ts` passes.
- `pnpm test packages/db/test/registry packages/db/test/hosting packages/db/test/contract packages/db/test/connection-failure.test.ts packages/db/test/reporting.test.ts` passes (pools.test.ts pins the sizes).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- `setDbLimits` is a setter for a whole process in `@erp/db` and changes no app that does not call it; the site app's five connections are three for tenants' data, one of them kept for inner transactions, and two for the platform's.

## For the reviewer

You did not see the work and try to break it. Every tenant's data goes through these files: compare the path without a call line by line with the state before. Then look for a deadlock, for a connection that is counted twice or never given back (an error, a cancelled query, a rotated password, a pool that ends while somebody waits), and for a tenant setting that survives on a connection given on. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S03b.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S03b.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S03b.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S03b: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Calling the setter (S08b), measuring under load (S11b), other sizes for other apps.
