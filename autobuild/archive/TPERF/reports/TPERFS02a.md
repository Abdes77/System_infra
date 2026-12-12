STATUS: DONE

TPERFS02a: the scoped-read benchmark. Both scopes, four sizes each, over an indexed and ready unit field, with a gate. The plans are recorded before the repair. Nothing under `packages/` was changed.

## Done when

- `pnpm verify` exited 0: `verify: ok`. The test step reported `Test Files 786 passed | 15 skipped (801)` and `Tests 30896 passed | 25 skipped (30921)`.
- `pnpm test tools/perf/test tools/kpi/test/k3.test.ts` passed: `Test Files 8 passed (8)`, `Tests 68 passed (68)`. The cases are:
  - **Schema view.** `tools/perf/test/k3-scoped.test.ts` "presents assignee as orgUnit, flagged indexed, and changes nothing else". It also checks that K3's own `schemaOf` still has a `user` field with no flag.
  - **Preparation statements.** "set the tenant, lock, check the layout, then fill and make the state row ready". The value is `indexValueSql` of the field. Also "read the state row, the entries and the records that need one" and "refuse a table name that is not a record table".
  - **Harness fill against `maintainIndex`, both layouts.** Two tenants are pinned `legacy` and `split` with `setRecordStorage`. Records are written through the store on the flagged `orgUnit` field, with real org units. The cases are:
    - names the layout's tables;
    - the store left 4 entries and a state row that is not ready;
    - the entries are deleted, the harness fill writes the same rows, and the state row becomes ready; other fields' entries are untouched;
    - nothing to do when the field is ready;
    - a fill stopped half way is completed;
    - a ready field with missing entries is filled again;
    - a changed layout is refused and leaves nothing behind.
  - **Both scopes.** For `orgUnits` and `orgUnitsBelow`: one `in` at the real ids, chunking above 200 ids, and each scope filled only from its own attribute.
  - **`pass`.** In `tools/kpi/test/k3.test.ts` "pass": true; false by one size; false when the policy build tips a size over (298 + 1.9 passes, 298 + 2.1 fails); false when the field is not ready. Also `resultOf` in the perf test.
  - **The row.** It names both scopes, the worst p95 and the verdict, and contains no "report only" or "never index candidates".
  - **The run.** It writes `docs/acceptance/k3-scoped.json` in the brief's shape and puts the scopes in order. It records no reading, no row and no file for an unreadable line or a missing or extra scope.
  - **`--gate`.** `scopedExitCode`: exit 1 only with `--gate` when `pass` is false.
- `K3_STEP=TPERFS02a pnpm kpi:k3 --scoped` exited 0 and printed `K3 scoped: worst list p95 493.7 ms; target missed (list p95 + policy build at most 300 ms)`. It wrote `docs/acceptance/k3-scoped.json`: `step` TPERFS02a, `unitFieldIndexReady: true`, both scopes with 13, 201, 2000 and 10000 ids, `worstListP95Ms` 493.7, `pass: false`. It also appended the `K3 scoped` row to `docs/KPI_LOG.md`. `find tools/perf tools/kpi -newer docs/acceptance/k3-scoped.json` lists nothing (0 files). `autobuild/kpi.json` is unchanged.
- After the run:
  - `node tools/kpi/k3-ready.mjs` printed `k3-ready: ready (3004 of 3004 index fields ready, fields status, amount, day)` and exited 0;
  - `pnpm perf:seed` printed `perf:seed: already done (2000000 records), nothing to do`.
- `pnpm exec tsx tools/perf/k3-scoped.ts --explain autobuild/reports/TPERFS02a-explain-before.txt` exited 0. The file has 4 sections (both scopes × page 1 and the late page, at 10,000 ids). Each section holds 5 statements with `EXPLAIN (ANALYZE, BUFFERS)`.

### Every scope and size (list p95 from 100 timed runs after 5 warm-ups, worst of page 1 and the late page; policy build is the median of 20; 520,611 of 2,000,000 records visible at every size)

| Scope | Unit ids | List p95 ms | Policy build ms | Sum ms (target 300) | Plan (lookup / walk1 / walk2 / scan) |
| --- | ---: | ---: | ---: | ---: | --- |
| orgUnits | 13 | 286.8 | 0.2 | 287.0 | 0 / 0 / 210 / 0 |
| orgUnits | 201 | 287.8 | 0.3 | 288.1 | 0 / 0 / 210 / 0 |
| orgUnits | 2000 | 331.4 | 1.4 | 332.8 | 0 / 0 / 210 / 0 |
| orgUnits | 10000 | 493.7 | 8.6 | 502.3 | 0 / 0 / 210 / 0 |
| orgUnitsBelow | 13 | 305.5 | 0.0 | 305.5 | 0 / 0 / 210 / 0 |
| orgUnitsBelow | 201 | 307.9 | 0.3 | 308.2 | 0 / 0 / 210 / 0 |
| orgUnitsBelow | 2000 | 335.2 | 1.6 | 336.8 | 0 / 0 / 210 / 0 |
| orgUnitsBelow | 10000 | 482.4 | 9.0 | 491.4 | 0 / 0 / 210 / 0 |

Verdict: target missed (`pass: false`). Only `orgUnits` at 13 and 201 ids are within 300 ms. Compared with T12CS11 (685 ms at 2000 ids and 2,395 ms at 10,000), the high sizes are much cheaper since T12C's `= any` repair. The low sizes are about 290 to 305 ms instead of 215.

Where the time goes: every list is answered by walk2 through five statements:
1. the settings;
2. the ready fields;
3. the status lookup probe: 20,001 entries, over `lookupMax`, wasted, about 12 ms of execution;
4. walk1: 2,000 day entries give too few matches, wasted, about 31 ms;
5. walk2: about 255 ms of execution.

In walk2:
- **Candidates.** The day walk gives 20,876 candidates. Each one is a primary-key probe into `records_v2_p00` under an `Append` with 31 subplans removed at run time, about 0.010 ms per loop × 20,876, roughly 210 to 230 ms, touching 56,114 hit and 27,390 read buffers. This is most of the cost at every size: the read condition cuts the visible records to 26 %, so walk1 cannot fill a page.
- **Rows tested against the read condition.** Only about 1,000 candidates pass status and amount and reach the read condition, and 254 rows pass it. The read condition is 50 `or`ed `= ANY($n)` over InitPlan arrays of 200: a parameter, not a constant, so no hashed array test. A row that matches no unit is compared with all 10,000 ids, about 30 µs per row. Walk2 execution is 256 ms at 10,000 ids against 226 ms at 13 (probe), so the id list costs only about +30 ms of execution.
- **Planning.** 14 to 16 ms per statement at 10,000 ids, × 3 statements, about 44 ms (about 20 ms at 13 ids).
- **Parameters.** 10,009 per statement and 136 kB of SQL text, sent three times: probe, walk1, walk2.
- **Client building.** Building the statements in the client takes about 61 ms at 10,000 ids against 3 ms at 13 (`listParts` runs twice and compiles 10,000 constants each time; ad hoc probe).

Wall time at 10,000 ids: median 427 ms, p95 486 ms. The server's planning plus execution is about 343 ms; the client building is about 61 ms; the rest goes to sending and binding the parameters.

For TPERFS02b:
1. Let the ready unit field's index cut the walk's candidates before the records are fetched. The unit `in` of the read condition, and the ready `status` eq, can be tested as semi-joins on `record_index_v2` (index-only scans on `(tenant, type, field, v_id|v_text, record_id)`). That cuts about 20,876 heap probes to the 26 % of the scope, or to about 3 % with status. The rows still come from the record table with the full filter and read condition.
2. Stop spending walk1 and the lookup probe when the scope makes them hopeless. For example, size the walk from the share the read condition admits, or go straight to the larger walk.
3. Send an id list as one array parameter: `= any($n::uuid[])`, with the `or` of 200-chunks on one field merged. That removes the 10,009 parameters and 136 kB per statement, most of the planning and client build time, and lets the array be hashed.
4. Build the SQL text once per list, not twice.

With item 1, the 13-id case should fall well under 300 ms. Items 3 and 4 remove most of the gap between 13 and 10,000 ids.

## Deviations

- **The harness was broken before this step.** `k3-scoped.ts` called `warmDataSet()` with no arguments, but its signature is `(tables, tenantId)`. It now uses `indexReadiness` and K3's `notMeasuredReason`, so it also refuses a big tenant that is not `split`, as K3 does.
- **A ready state row is not trusted alone.** The unit field counts as ready only when its state row is ready **and** its entries match the live records that have a value. Otherwise it is filled again. Reason: `pnpm perf:seed --resplit` copies the old index table, which never had the unit field's entries, while the state row stays ready. This is recorded in `docs/DECISIONS.md`.
- **The fill is one migrator transaction.** It runs under the tenant's shared records lock. The table names come from `tableOf` and `indexTableOf` inside a migrator tenant read (`getTenantDb(id, 'migrator').read`), and the layout is checked again in the fill transaction. A stopped run leaves the state before it, so "completed by the next one" holds by refilling.
- **The untimed calls run without limits.** These are the page check with `RECORD_INDEX=off`, the visible count and `--explain`. In the harness process they run with `TENANT_TX_LIMIT_MS=0`, `TENANT_STATEMENT_TIMEOUT_MS` of one hour and a long guard time limit. The visible count uses `exactCount: true`, because a plain count stops at 10,000. The timed runs keep every limit.
- **`--explain` output is abridged.** It cuts lines over 2,000 characters (one id list is up to 400 kB) and prints each statement's parameter count with its first 12 parameters, so the file is 264 kB, not several MB. Statements that are not queries would be run as sent and marked, not explained.
- **Old result members.** The members of T12CS11's result line (`visible`, `unitIds`, `listP95Ms`, `plan`, `sizes`) describe the `orgUnitsBelow` scope, as before. `runScoped` recomputes `targetMs`, `worstListP95Ms` and `pass` rather than trusting the line.
- **A stray row in `docs/KPI_LOG.md`.** One "no reading" row (`| 2026-12-11 | TPERFS02a | K3 | no reading: ... failed (1) |`) is there from an earlier attempt, before the fix above: the visible count hit the 10-second statement timeout at 10,000 ids. It is a real trace of that run, so I left it.

Skipped: none (no account or key needed).

Use existing code (rule 14): no search, as the brief says (the platform's own harness). Percentiles and timing are the ones already in `k3-scoped.ts`.

UI_DEFERRED: none (no screen built).
