# TRST1S11 · Integrate: other tenants untouched on both targets, and the rehearsal

## Outcome

The whole restore runs end to end, through the admin app with its job and through the command,
and two measurements prove what the owner asked: no other tenant is touched (KR1) and the
restored tenant equals the restore point (KR2), on the one-database layout of `test` and the
three-database layout of `split`; a rehearsal at 20,000 records times it (KR4).

- `packages/server-admin/test/restore/other-tenants.test.ts`: because other test files write to
  the shared test databases while it runs, it works in scratch databases of its own (prefix
  `erp_trst1_`, made as the local superuser, migrated with `pnpm db:migrate` and the role URLs,
  dropped in `afterAll`, as `packages/server-admin/test/staff-roles/scratch.ts` does; the
  layout follows `ERP_TEST_ENV`: one database under `pnpm test`, a platform and two tenant
  databases `main` and `b` under `pnpm test:split`). It seeds tenants A and B (B in `b` under
  split, and a user who is a member of both), a staff owner, files and pending events; takes a
  fake capture; changes both tenants; fingerprints every row of every schema of every database
  (`tenant`, `jobs`, `meta`, `pgboss`, `platform`, `auth`, `staff`: primary key (a table without
  one is keyed by the row's `md5`), `xmin`, `md5(row::text)`); then runs a dry run and a real run for A twice: once through
  the admin app in process (`tenantRestore.preview`, `.start`, with the feature switched on by
  `overrides.setFeature`, draining only the restore job with the jobs harness) and once through
  the command (`pnpm tenant:restore preview` / `start` on that environment). After each: every
  row that is not A's has the same key, `xmin` and `md5`; the only new rows that are not A's are
  the run rows and the staff audit rows of the run (a row outside schema `tenant` is A's when a
  column `tenant_id`, `organization_id` or `reference_id` holds A, as `RESTORE_OUTSIDE` lists,
  or a queue job's data names A); and A's `restore` tables equal the capture (KR2).
- `tools/rehearse/tenant-restore.ts` and the script `"rehearse:tenant-restore": "tsx
  tools/rehearse/tenant-restore.ts"` with `[--log] [--gate]`: on target `rehearsal`
  (`erp_rehearsal`, dropped and rebuilt on every run as `tools/rehearse/restore.mjs` does;
  never at the same time as `rehearse:upgrade` or `rehearse:restore`), seeds `acme` with 20,000
  records, files and members and `globex`; captures; changes both; previews and starts a restore
  of `acme` with the command's code; checks KR1 (every row not of acme unchanged) and KR2; times
  the real run and the swap (KR4: run at most 120 s, swap at most 10 s); prints one line per
  check and a last line `rehearse:tenant-restore ok|FAIL ...`; drops its captures and copies at
  the end; with `--gate` exits 1 when KR1, KR2 or KR4 misses; with `--log` appends rows for KR1,
  KR2 and KR4 to `docs/KPI_LOG.md` (date, step, KPI, reading, note) and writes the readings to
  `autobuild/kpi.json` with `writeReading` of `tools/kpi/lib.mjs`.
- Seams: run every restore test together, fix what breaks between the engine, the job, the
  command and the sources (fix code, never a test of an earlier step). `docs/ARCHITECTURE.md` is
  brought up to date by TRST1S13, not here.
- Report (`integrate`): a `Plan changes needed:` line listing TRST1S12, TRST1S12a and TRST1S13
  brief corrections, or "none".

## Read

- `docs/design/part-38.md` sections 9 (tests and measurements), 5
- `packages/server-admin/test/staff-roles/scratch.ts` (scratch databases)
- `tools/rehearse/restore.mjs`, `tools/rehearse/lib.mjs`, `tools/perf/seed.ts` (seeding many
  records), `tools/kpi/lib.mjs` lines 1-60, `tools/checks/kpi-log.mjs`
- `packages/server-admin/src/restore/outside.ts`, `engine.ts`; `tools/tenant-restore/cli.ts`
- `packages/server-admin/src/testing.ts` (`staffApp`, `signInStaff`), `packages/jobs/src/testing.ts` (head)

## Owns

- `packages/server-admin/test/restore/other-tenants.test.ts`, `packages/server-admin/test/restore/scratch.ts`
  (or a shared helper of that folder)
- `tools/rehearse/tenant-restore.ts`, `package.json` (one script)
- `docs/KPI_LOG.md` (rows appended by the rehearsal), `autobuild/kpi.json` (readings)
- seam fixes in `packages/server-admin/src/restore/**`, `tools/tenant-restore/cli.ts`

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`; frozen files; migrations; `tools/kpi`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/other-tenants.test.ts` passes
- `pnpm test:split packages/server-admin/test/restore/other-tenants.test.ts` passes
- `pnpm rehearse:tenant-restore --gate --log` exits 0 (run it in the background: it takes minutes)
- `node tools/checks/kpi-log.mjs KR4` exits 0
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left
- the report has the line `Plan changes needed:`

## Out of scope

- The independent review (TRST1S12), the acceptance suites (TRST1S12a), documents (TRST1S13).
