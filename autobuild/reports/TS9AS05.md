STATUS: DONE

# TS9AS05: isolation cases of the reporting copy (K1, design 5.1) and the threat-model row

New file `packages/server/test/isolation/reporting-copy.test.ts`, with seven cases `TS9A case 1:` to `TS9A case 7:`.
Tenants A and B are made with `seedTenant`. They share type and role ids, as two tenants on one template do. Each has six records written through `records.create`, a type of its own, an owner with a full role and a member whose role hides `x_secret` and reads only `x_kind = open`. B's rows are checked as present (superuser count) in case 1, and B also writes the same change in case 2.
The stand-in is `reportingStandInEnv` with `vi.stubEnv`, and it is undone. The file uses one application name and calls `endReportingPools()` after every case and in `afterAll`. The probe is `setReportingProbeForTests`, cleared after every case. `tenantDbFor` is imported from `../../../db/src/tenant-db.ts`. The file names no `*_DATABASE_URL` variable: a blank variable gets its name from the keys `reportingStandInEnv` returns.

No case found a leak, so no product code changed and no finding was added.

## Done when

- **`pnpm verify` exits 0 within 1000 s.** Ran `pnpm verify`. Output: `verify: pnpm test ok in 907.5 s` / `verify: ok in 907.6 s`, exit 0.
- **`pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` runs the seven cases and they pass.** Output: `Test Files 1 passed (1)`, `Tests 7 passed (7)`. It was run again after the final edit, with the same result. It also passes with `RECORDS_TEST_LAYOUT=legacy`: 7 passed.
- **The same command passes with `ERP_TEST_ENV=split`.** Output: `Test Files 1 passed (1)`, `Tests 7 passed (7)`. Under split, the other database `b` is used in cases 4 and 7. Case 4 also checks a tenant C made in database `b`, which reads its own database.
- **`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.**
  - K1 output: `K1: 0 leaks (1608 cases, 0 failed; tenant tables covered 69 of 69; tenant procedures covered 143 of 143; tenant jobs covered 32 of 32)`, exit 0.
  - K2 output: `K2: 100% (12299 of 12299 matrix cases pass, 0 fail ...)`, exit 0.
- **`node tools/checks/findings.mjs --schema` exits 0 with the new row, and `--closed TS9AS05` exits 0.**
  - `--schema` output: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`, exit 0. This needed a repair of three T21B rows; see Deviations.
  - `--closed TS9AS05` output: `findings ok: every finding of TS9AS05 is closed by its test`, exit 0.
  - The new row is `Reporting copy (track TS9A)`, added after the TRST1 rows of the restore table. Its proofs are `packages/server/test/isolation/reporting-copy.test.ts` and `packages/db/test/reporting.test.ts`.
- **The DECISIONS lines are there, there is still one `.begin(` in `tenant-db.ts`, and no new file sets `app.tenant_id`.**
  - `docs/DECISIONS.md` ends with four TS9AS05 lines:
    - the two lines the brief gives, word for word;
    - the THREAT_MODEL repair;
    - the measured connection peak.
  - `grep -c "\.begin(" packages/db/src/tenant-db.ts` prints 1.
  - The new test file has no `set_config`. It only reads `current_setting('app.tenant_id', true)`.

## Connection budget

`pnpm test:split` was sampled every second (`psql` as postgres; the sampler was stopped afterwards). `max_connections` is 100.

- **First run:** peak `count(*)` was 102, which is 97 client backends, because `pg_stat_activity` also counts 5 background processes.
- **Second run:** after this file ended its pool after every case, the peak was 100 (95 client backends).
  - At every peak sample, 0 connections of the track's reporting pools (`application_name like 'erp_rep%'`) were open.
  - Their own peak was 10, at a moment when the cluster held 30 connections in total.
  - So the near-limit peak comes from the whole suite running in parallel, not from the track's pools.
- `max_connections` was not raised.

Both `pnpm test:split` runs had the same 3 failures, all in `packages/server/test/health/ready-route.test.ts`. That file also fails on its own under split (`ERP_TEST_ENV=split vitest run packages/server/test/health/ready-route.test.ts`: 3 failed). The failures do not come from this step, which changes no source file. `pnpm verify` (the non-split run) is green.

## Deviations

- **Repair outside the one added row.** Before this step, `findings.mjs --schema` already failed on the three `Offline … (track T21B)` rows of the first boundary table in `docs/THREAT_MODEL.md`. Their proof cells hold case numbers in parentheses, such as `(T21B 1, 5, 7, 8)`, and the check splits that cell on commas.
  - Because "`--schema` exits 0" is a Done-when item, I moved those case numbers unchanged to the end of the Control cell of the same rows.
  - The proof cells now list only paths. No other text changed.
  - This is recorded in DECISIONS.
- **Case 2 through the copy.** Role `client` may read `tenant.outbox` but has no SELECT on `tenant.audit_log` or `jobs.due`. So "through the copy" checks the outbox, and the database itself (superuser) checks all three tables. A control change for B with the same request id proves the query finds such rows.
- **Pool ending.** The file ends its reporting pool after every case (`afterEach`), which goes slightly beyond the brief's `afterAll`. This is the pool reduction the connection-budget rule asks for.

## Skipped

None. No live check is needed.

## Rule 14 / 15 / 16

- **Rule 14:** this step implements nothing generic (tenant isolation tests only), so nothing was searched.
- **Reuse:** the file uses the existing helpers:
  - `seedTenant`, `signInAs` and `testApp`;
  - `callAs` and `REFUSED` from `api.ts`, and `PLAN` from `world.ts`;
  - `grantFeatures` from `print/support.ts` and `superuserQuery`;
  - `poolProbe`, `reportingStandInEnv`, `setReportingProbeForTests`, `endReportingPools`, `tenantDatabases` and `createTestTenant`;
  - `recordTablesOf` and `tableOf`.

  No new shared helper was added. The small local functions (`see`, `openOfName`, `connectionsOf`) live in this file.
- **Rule 16:** no UI.

## Review owed

The independent review under `docs/REQUIREMENTS.md` section 12 (opus, high) is the step's review. It should also confirm that no read on the copy returns record data that skipped the record store. The Fable second look is owed (`autobuild/FABLE_OWED.md`).
