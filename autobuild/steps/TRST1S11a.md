# TRST1S11a · Integrate: other tenants untouched on both layouts, through the app and the command

## Outcome

The whole restore runs end to end, through the admin app with its job and through the command,
and a whole-database comparison proves what the owner asked: no other tenant is touched (KR1) and
the restored tenant equals the restore point (KR2), on the one-database layout of `test` and the
three-database layout of `split`.

- `packages/server-admin/test/restore/other-tenants.test.ts`. Other test files write to the
  shared test databases while it runs, so it works in scratch databases of its own (prefix
  `erp_trst1_`, made as the local superuser, migrated once per file with `pnpm db:migrate` and the
  role URLs, dropped in `afterAll`, as `packages/server-admin/test/staff-roles/scratch.ts` does).
  The layout follows `ERP_TEST_ENV`: one database under `pnpm test`, a platform and two tenant
  databases `main` and `b` under `pnpm test:split`.
- Setup: tenants A and B (B in `b` under split), a user who is a member of both, a staff owner,
  files and pending events; a fake capture (its own tag); changes to both tenants; the feature
  switched on for A with `overrides.setFeature`. Then, **after all setup**, fingerprint every row of
  every schema of every database (`tenant`, `jobs`, `meta`, `pgboss`, `platform`, `auth`, `staff`:
  primary key, a table without one keyed by the row's `md5`; `xmin`; `md5(row::text)`).
- Two flows, each a dry run then a real run for A, each followed by the comparison:
  1. through the admin app in process: `adminTestApp` of `src/testing.ts` with an injected staff
     session (no `auth.session` or `staff.session` rows are written), `tenantRestore.preview`,
     `.start`, draining only the restore job in process with the jobs harness, no worker (so no
     worker heartbeat rows appear);
  2. through the command (`main(argv)` of `tools/tenant-restore/cli.ts` on that environment).
- The comparison: every row that is not A's has the same key, `xmin` and `md5`. A row outside
  schema `tenant` is A's when a column `tenant_id`, `organization_id` or `reference_id` holds A
  (as `RESTORE_OUTSIDE` lists), or a queue job's data names A. The only allowed new or changed
  rows that are not A's are listed explicitly by table: `platform.tenant_restore_runs` (the runs of
  the flow) and `platform.staff_audit` (their rows), nothing else. And A's `restore` tables equal
  the capture (KR2; `config_versions` and `config_state` after setting aside the republished
  version of TRST1S06).
- The live test `packages/server-admin/test/live/restore-neon.live.test.ts` gets the dry run of
  tenant number one that `docs/HUMAN_TODO.md` 12.TRST1-1 describes (still skipped without
  `NEON_API_KEY`); if what you build differs from that item, change at most its three lines.
- Seams: run every restore test together and fix what breaks between the engine, the job, the
  command and the sources (fix code, never a test of an earlier step). `docs/ARCHITECTURE.md` is
  brought up to date by TRST1S13.
- Report (`integrate`): a `Plan changes needed:` line listing the briefs of TRST1S11b, TRST1S12,
  TRST1S12a and TRST1S13 that no longer match, with the correction, or "none".

## Read

- `docs/design/part-38.md` sections 5, 9
- `packages/server-admin/test/staff-roles/scratch.ts`, `packages/server-admin/test/restore/support.ts`
- `packages/server-admin/src/restore/outside.ts`, `engine.ts`; `tools/tenant-restore/cli.ts`
- `packages/server-admin/src/testing.ts` (`adminTestApp`, `staffApp`), `packages/jobs/src/testing.ts` (head)
- `docs/HUMAN_TODO.md` item 12.TRST1-1

## Owns

- `packages/server-admin/test/restore/other-tenants.test.ts`, `packages/server-admin/test/restore/scratch.ts`
- `packages/server-admin/test/live/restore-neon.live.test.ts`, `docs/HUMAN_TODO.md` (12.TRST1-1, three lines at most)
- seam fixes in `packages/server-admin/src/restore/**`, `tools/tenant-restore/cli.ts`

## Do not change

- The test files of TRST1S01 to TRST1S10 (as TRST1S10b hardened them); frozen files; migrations; `tools/kpi`.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/server-admin/test/restore/other-tenants.test.ts` passes within 120 seconds
  (scratch databases built and migrated once in the file)
- `pnpm test:split packages/server-admin/test/restore/other-tenants.test.ts` passes
- `pnpm test packages/server-admin/test/restore tools/tenant-restore` passes
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left
- the report has the line `Plan changes needed:`

## Out of scope

- The rehearsal (TRST1S11b), the review (TRST1S12), acceptance (TRST1S12a), documents (TRST1S13).
