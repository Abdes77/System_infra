No changes needed.

Independent review (docs/REQUIREMENTS.md section 12) of step TS9AS05, diff d8184a62..9bbbbf46. The reviewer did not see the work being done.

## What was checked

- **The brief's seven cases** in `packages/server/test/isolation/reporting-copy.test.ts`, each against its clause:
  - Every case keeps B's rows present. Both tenants are written through the API, and the shared type and role ids make "only A's rows" a real test.
  - Case 1 records `pg_backend_pid()` inside the read. It then probes all ten connections of the pool (pool size 10, ten concurrent probes holding `pg_sleep(0.1)`), so the recorded pid is always among them. This is repeated after a read, a `TransactionTimeoutError`, a throw in `fn` and the recovery-conflict rerun, on the copy's pool and on the main pool.
  - Case 2 refuses role `client` and role `admin`, and `authorize` never runs. A control write for B with the same request id proves that the audit, outbox and `jobs.due` queries can find such rows. The copy can only be checked through the outbox, because `erp_client` has no SELECT on `audit_log` or `jobs.due`. That deviation is reported and reasonable.
  - Case 3 asserts that the probe is never asked and that no connection with the stand-in's name is open.
  - Case 4 covers `zz`, and the other database under split in both directions.
  - Case 5 covers all three fallback reasons.
  - Case 6 compares `csv`, `rows` and `truncated` with and without the copy, for a member with a hidden field and a read condition and for the owner. It also checks that B's type is refused in the same way.
  - Case 7 covers the admin-role stand-in and, under split, the other database. It expects exactly one `reporting.fallback` line.
- **Mutation checks**, each made in the working tree and reverted byte for byte (`git status` is clean):
  - The tenant prologue set with `set_config(..., false)`, so the setting stays on the session. Case 1 fails.
  - The reporting route opened for any role, not only `client`. Case 3 fails.
  - The user and database check in `proveIdentity` removed. Case 7 fails under `ERP_TEST_ENV=split`. Without split, the admin stand-in is still refused by `unsafeReason`, as the threat-model row describes.
- **No read of record data on the copy skips the record store.** The only product use of `{ copy: 'reporting' }` is `records.exportCsv` in `packages/server/src/procedures/csv.ts`.
  - It reads records only through `createRecordStore` with the caller's `storeDeps`: policy, schema and actor.
  - Its other read on the copy, `fileNames`, looks up file names only for the record ids that the store returned. Those are keyed by tenant, record and field.
- **The threat-model row** (`Reporting copy (track TS9A)`) matches the code: `routeOf` routes only role `client`, `runWriteTransaction` refuses before any statement, and `proveIdentity` makes the checks the row lists.
  - The move of the case numbers in the three T21B rows changes no meaning. It was needed because `findings.mjs --schema` already failed on those rows before this step.
- **DECISIONS:** the two lines the brief gives are word for word, the measured peak line is present, and the lines are added only at the end.
- **Plan checks:** one `.begin(` in `tenant-db.ts`, no `set_config` and no `*_DATABASE_URL` name in the new file.
- **Frozen files and third-party code:** no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- **Duplicates:** the file reuses the existing helpers (`seedTenant`, `callAs`, `REFUSED`, `PLAN`, `poolProbe`, `reportingStandInEnv`, `superuserQuery`, `recordTablesOf`, `tableOf`). It adds no duplicate helper.

## Commands run

- `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts`: 7 passed.
- `ERP_TEST_ENV=split pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts`: 7 passed.
- `node tools/checks/findings.mjs --schema` and `--closed TS9AS05`: both exit 0.
- `pnpm verify`: exit 0, `verify: ok in 928.3 s`.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` were not run again. The builder's runs are in its report.

## Notes, not defects of this step

- **Connection budget:** the peak under `pnpm test:split` was 100 of `max_connections` 100, which is 95 client backends. That is within 10 of the limit.
  - The builder did what the brief allows: this file ends its stand-in pool after every case, and the track's pools were measured at 0 connections at the peak samples.
  - The headroom of the whole split suite is thin, and it belongs to the whole suite, not to this track.
- **`pnpm verify` time:** 928 s, close to the 1000 s limit of the Done-when item.
- **Split failures:** under split, `packages/server/test/health/ready-route.test.ts` fails three cases when run on its own (queue counts doubled across two databases). This step did not cause it, and it is outside its scope.
