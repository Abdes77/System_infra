STATUS: DONE

# TS9AS07: Integrate the reporting copy into the local stack and run every part together

Attempt 2. The code is the same as in attempt 1. Attempt 1 failed only because the gate's `pnpm verify` passed 1000 s.
Every command below was run again in this attempt, on 2026-12-22, and all numbers are from these runs unless marked "attempt 1".

**Open risk: `pnpm verify` passes, but close to its limit.** It took 919 s and 985 s in this attempt, so the gate can time out again on a slow machine. See item 1.

## What changed

- `tools/dev/stack.mjs`: for targets `dev` and `e2e`, `REPORTING_TENANT_DATABASE_URL` is the `CLIENT_TENANT_DATABASE_URL` that `env` already holds, with `application_name=erp_reporting` added at run time. `e2e/extras/csv.spec.ts` now exports through the stand-in.
- `docs/DECISIONS.md`: the two lines of items 2 and 3. They now hold this attempt's readings.
- `docs/KPI_LOG.md`: two KR2 rows, written by `pnpm perf:csv` (one per attempt).
- No repairs. `tenant-db.ts`, `reporting.ts`, `env.ts` and `csv.ts` are unchanged, and no test was added, changed or loosened.

## Done when

### 1. `pnpm verify` exits 0 within 1000 s

| Run | Exit | Time | Tests |
| --- | --- | --- | --- |
| Before the other commands | 0 | 919 s | 947 files, 33,844 passed |
| Last, with the final working tree | 0 | 985 s | 947 files, 33,844 passed |

Why attempt 1's gate timed out, as far as I could find:

- **Everything was slower, not one part.** Over the 922 test files both logs hold, the gate run used 2,488 s of test time, my first run 2,146 s and the TS9AS06 gate run 2,023 s. Lint took 7.6 s in the gate run and 3 to 5 s in mine.
- **The machine's speed varies.** A one-second single-core `openssl speed` test, repeated, gave between 0.96 and 1.53 GB/s. This is the likely cause; I did not prove it.
- **It is not this track's tests.** `csv-reporting`, `reporting`, `reporting-copy` and `reporting-fallback` together take about 14 s of 2,295 s of test time.
- **Pruning did not help.** The 985 s run came straight after deleting 1,404 closed test tenants and a vacuum of `erp_test`; the 919 s run started with about 1,400 leftover active tenants.
- The earlier gate runs of this track spent 779 to 922 s in the test phase.

I left the limit, `vitest.config.ts` and `tools/verify.mjs` alone: they are protected, and rule 4 forbids making verify do less. The test tenants were pruned again after the last run.

The gate's log also has one failed test, `packages/server/test/request-path/route-limiter.test.ts` ("600 POST ... call 601 is 429"). It passed in both of my verify runs. See "For the chain session".

### 2. `pnpm test:e2e` exits 0, and nothing is left listening

- `184 passed (34.7m)`, exit 0, 2,095 s. The suite timeout is 2,400 s and `minPassed` is 184. (Attempt 1: 184 passed, 2,000 s.)
- The log has no `reporting.fallback` line. `pg_stat_activity`, sampled every second, showed a connection named `erp_reporting` in 21 of 2,004 samples, at most 1 at a time, so the export did use the stand-in.
- Ports 3000, 3001, 3100, 3101, 3120, 12111 and 5434 were checked with `/dev/tcp` after the suite and again after the last verify: none open. `pnpm db:replica status` prints `replica: not running`.

### 3. The two DECISIONS lines, with the six timings

Each run is `pnpm test:e2e e2e/extras/csv.spec.ts`, timed end to end, alternating without and with the change. The servers stopped between runs. All six exited 0.

| | Run 1 | Run 2 | Run 3 | Median |
| --- | --- | --- | --- | --- |
| Without the change | 87.2 s | 89.2 s | 88.0 s | **88.0 s** |
| With the change | 88.3 s | 89.3 s | 92.7 s | **89.3 s** |

The median is 1.3 s slower. The allowance is 4.4 s (5 %), so the change is kept. Attempt 1 measured 84.3 s without and 85.2 s with.

- `- TS9AS07: the local stack exports CSV through the reporting stand-in (csv.spec.ts median 88.0 s without, 89.3 s with)`
- `- TS9AS07: peak connections during pnpm test:split: 102 of max_connections 100 (count(*) of pg_stat_activity sampled every second, which includes the background processes, so 97 client backends; max_connections not raised)`

### 4. The other commands of item 3, and one `.begin(`

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test packages/db/test/reporting packages/server/test/csv` | 0 | 9 files, 70 tests passed |
| `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` | 0 | 7 tests passed |
| `pnpm test:replica` | 0 | 3 of 3 passed on the real standby, 38.7 s, `replica: stopped` |
| `pnpm perf:csv` | 0 | 50,000 rows: main p50 10,162.6 ms, reporting p50 9,893.8 ms, -3 % |
| `pnpm db:reporting status` | 0 | `no reporting copy is configured` |
| `pnpm check:selftest` | 0 | `selftest ok: 161 fixtures of 29 checks` |
| `pnpm test:split` (sampled) | **1** | 33,936 passed, **3 failed** |
| `grep -c "\.begin(" packages/db/src/tenant-db.ts` | 0 | `1` |

`pnpm test:split` does not pass. All three failures are in `packages/server/test/health/ready-route.test.ts`, which came from main (TOBXS04, commit 1df521a6) and which this track did not change. Attempt 1 reported the same three failures at the merge base with `origin/main`; I did not repeat that check. At most 12 connections of the reporting pools were open at any time during the split run.

### 5. The review of item 5 and `Plan changes needed:`

Both are below.

## Review of the combined diff (item 5)

I read `git diff origin/main...HEAD` for `packages/db/src`, `packages/server/src`, `packages/api-contract`, `.env.example`, `vitest.config.ts`, `tools/accept/suites.json`, `tools/db/lib.mjs` and `tools/perf/writes.ts`, plus the working tree. I searched the whole diff for the URL and variable rules. I did not read `tools/db/replica.mjs`, `tools/db/reporting.mjs`, `tools/perf/csv.ts` or the test files line by line. No MUST finding.

- **Record data on the copy goes through the record store.** The only product caller of `{ copy: 'reporting' }` is `records.exportCsv`. It builds its store from `storeDeps`, the same object `accessFor` built the request's store from (schema, policy, actor, `actorOrgUnitId`), with only `db` replaced.
- **No read path returns copy data that skipped the store.** The export's one direct query, `fileNames`, reads file names only for record and file ids in rows the store returned. It is limited to the tenant and the type.
- **Pool choice and role rule.** Only role `client` asks for the copy's state. Other roles never open a reporting pool, and only the variable of the tenant's own database id is used.
- **One prologue.** There is one `.begin(`, in `inTenantTransaction`. The copy changes the pool and the statement time limit, nothing else.
- **Identity check.** Before first use the copy must pass `unsafeReason` for `client`, have the same user and database name as the database itself, and have the same `system_identifier` when both can be read.
- **Reruns.** A recovery conflict or a lost connection reruns the read at most once, on the database itself, through the same function.
- **Read-only refusal.** `runWriteTransaction` rejects a reporting handle before any lookup or statement.
- **URLs.** In `apps` and `packages` no `*_DATABASE_URL` name was added outside `packages/db`, and `db-access` passes in verify. The added `postgres://` texts in code are dummy test fixtures; no real DSN is committed.
- **No duplicates.** The reporting pool uses the existing `pools` map through `poolOfUrl`; the safety check reuses `unsafeReason`; the performance tool reuses the harness of `writes.ts`.
- **Connection budget.** The copy adds one more pool of up to ten connections per reporting URL and process.

## Deviations:

- The variable is set in a block right after the `env` object, not as a member inside it, because it needs the merged `CLIENT_TENANT_DATABASE_URL`.
- `pnpm test:split` exits 1, for the main-branch failures in item 4. I made no repair outside the track.

## Skipped:

None. The real standby ran.

## Use existing code (rule 14)

No search was needed: this is glue in the local stack. No package was added and nothing was copied.

## UI_DEFERRED

None.

## For the chain session:

- **`pnpm verify` is near its 1000 s limit on this machine** (919 s and 985 s here, over 1000 s in the last gate). Any track can hit this.
- **`packages/server/test/health/ready-route.test.ts` fails 3 tests under `pnpm test:split`.** Calls and counts come out doubled (2 instead of 1, 4 instead of 2). The likely reason is that split has two tenant databases and the stubs are counted once for each.
- **`packages/server/test/request-path/route-limiter.test.ts` can fail by chance.** The limiter's windows follow the clock minute (`Math.floor(now / windowMs)`), so when the 601 calls cross a minute boundary, call 601 is not refused. The test needs a fixed clock.

## Plan changes needed:

- **TS9AS08:**
  - Step 1 says pruning keeps verify "well inside its 1000 s". It did not here: 985 s right after a prune. Expect 780 to 1000 s, start verify with nothing else running, and use the one allowed rerun if it times out.
  - The browser suite now exports CSV through the stand-in, so the `Browser suite:` reading also covers Q32.6. It took 2,095 s of its 2,400 s.
- **TS9AS09:**
  - Items 1 and 2 (ARCHITECTURE and RUNBOOK, "Reporting copy"): add that `pnpm dev:stack` (targets `dev` and `e2e`) sets `REPORTING_TENANT_DATABASE_URL` to the client role's own tenant URL with `application_name=erp_reporting`. `pnpm db:reporting status` in a plain shell still prints `no reporting copy is configured`, because the variable exists only in the stack's processes.
  - Item 5 (BUILD_REPORT), Q32.6: add the proof "`e2e/extras/csv.spec.ts` through the stand-in (TS9AS07, median 88.0 s without, 89.3 s with)".
  - "Done when", `pnpm verify` within 1000 s: the same timing risk as TS9AS08.
