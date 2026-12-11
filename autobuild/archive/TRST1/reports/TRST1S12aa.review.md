# Review of TRST1S12aa

No changes needed.

## What I checked

- **Nothing weakened.** The diff (`11bef410..fc63fcd1`) changes only the `beforeAll` setup in `swap`, `auth`, `dry-run`, `guards` and `other-tenants`, the `drive` poll in `procedures` and `other-tenants`, and the setup of `packages/server/test/isolation/tenant-restore.test.ts`.
  - No `it(`, `expect` or assertion was added, removed or changed.
  - No `retry` was added, and no `*_MS` case or hook timeout changed.
  - `vitest.config.ts`, `suites.json` and `tools/verify.mjs` are untouched, and no file of another track changed.
  - Per-file test counts are unchanged. The restore-folder run gives 18 files and 191 tests, the same as the builder's run.
- **Polling.** The new `drive` loop checks every 200 ms. It stops on a stop state and throws after 66 s (other-tenants) or 44 s (procedures) of sleeping. That equals the old 60 × 1.1 s and 40 × 1.1 s of sleep, and the wall-clock deadline is longer because the checks themselves now take more time.
  - Extra `runJobsUntilIdle` passes before the 1 s `again` is due find nothing ready. They claim and write nothing, so TRST1S10b's scoped counts are unaffected.
- **Parallel seeding.**
  - `seedRestoreTenant` calls `ensurePlan` concurrently. It inserts the same keys in the same order with `on conflict do nothing`, so concurrent callers wait on each other and cannot deadlock.
  - Users, tenants and organisations are distinct per call.
  - `fillTables` runs per tenant in its own transaction. Any shared parent row is inserted in the same table order and is covered by the existing 23505 savepoint, so there is no deadlock.
  - In `other-tenants`, A is still seeded before `seedTenantB`, which needs A's plan.
  - The isolation test's `seedRow` runs for A and B in separate tenant transactions.
- **Scoping.** Tags, tenant ids, source databases, the one capture per file in `beforeAll`, and the `afterAll` clean-up are all unchanged. No `erp_rst…` or `erp_trst1_…` database is left (count 0 after my runs).
- **Isolation test fix.** The test now waits until `takenAt + 1 s` has passed before it makes the after-point changes. This is correct: the restore point every case uses is `takenAt + 1 s`, and both the JS clock and the database `now()` read the same host clock. It only makes the test's own premise hold, and the assertion is unchanged.
- **Brief deviation.** The builder reports that the files already had one capture per file and one scratch layout per file. That matches the code. Run copies and the `pg_dump` inside a capture are product code, which is frozen for this step.
- **Licences.** Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

## Commands I ran (working tree as left by the step)

- `pnpm test packages/server-admin/test/restore packages/db/test/restore packages/db/test/snapshot tools/tenant-restore packages/server/test/isolation/tenant-restore.test.ts`: 18 files and 191 tests passed in 40 s.
- `pnpm test` of other-tenants, tenant-tables and outside: 3 files and 18 tests passed.
- `pnpm test:split` of the same three files: 3 files and 19 tests passed.
- `pnpm rehearse:tenant-restore --gate`: ok, total 17.5 s.
- `pnpm kpi:k1 --gate`: 0 leaks across 1127 cases.
- Timed `pnpm verify`: exit 0 in 751 s, with 678 files passed and 15 skipped, and 25478 tests passed. This ran on the databases as the builder left them.
