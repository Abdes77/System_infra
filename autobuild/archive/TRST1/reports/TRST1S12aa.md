STATUS: DONE

# TRST1S12aa · Make the restore tests' share of `pnpm verify` small enough for the accept limit

Verify before: TRST1S12a measured 857 s for a direct `node tools/verify.mjs` and over 1000 s (timed out twice) in the accept run. My step-1 measurement, a timed `pnpm test` on the databases as found (`erp_test` 113 MB), took 658 s and exited 0 (678 files passed, 15 skipped). The full verify adds about 150 s of typecheck, lint and check to that.
Verify fresh: 813 s, exit 0. The run was `s=$(date +%s); pnpm verify > v1b.log; echo $? $(( $(date +%s) - s ))` and printed `0 813`; the test part was 665.5 s with 678 files passed.
Verify after one: 812 s, exit 0. The same command printed `0 812`; the test part was 686.1 s with 678 files passed.
erp_test size: 113 MB before step 1, 131 MB after it, 148 MB after the "after" run, which is the size before the first reset. It was 12 MB after each reset, 81 MB after the fresh verify and 97 MB after the second verify. No `erp_rst...` or `erp_trst1_...` database is left.

## What the measurement showed

Every owned file already took exactly one capture, in `beforeAll` (TRST1S03's rule, kept by TRST1S05a to TRST1S11a). Its cases reused that capture. `other-tenants.test.ts` already built its scratch layout once per file and dropped it in `afterAll`.

That left no repeated capture and no repeated scratch copy to remove. Run copies (`create database ... template`) are made by the product engine for each run a case starts; changing that would need a product change, and product code is frozen here.

The owned files take about 70 s of test time in the JSON report, or about 125 s with hooks in the reporter's per-file time. With 4 workers that is about 30 s of wall-clock time in a run of 650 to 690 s. The 250 to 300 s share the brief estimates for the restore tests does not show up on this machine today.

What I cut was the remaining serial and fixed-sleep work:

- **Seeding side by side.** The staff member and the tenants of `swap`, `auth`, `dry-run`, `guards` and `other-tenants` are now made with one `Promise.all`. In `other-tenants`, A is seeded first because its seeding creates the plan that B's `createTestTenant` row refers to; running them together failed with an FK error, so A stays first. The per-tenant fills before and after the capture (`fillTables` in `swap` and the per-tenant block in `other-tenants`) also run side by side, each tenant in its own transaction. In `packages/server/test/isolation/tenant-restore.test.ts`, A's and B's rows of each table are seeded side by side.
- **Shorter polling.** `drive` in `procedures.test.ts` and `other-tenants.test.ts` now checks every 200 ms instead of sleeping a fixed 1.1 s. It stops as soon as the run reaches a stop state. Its total wait is the same or longer: 40 × 1.1 s = 44 s and 60 × 1.1 s = 66 s of waiting, counted without the time spent working.

Before/after table of owned files. Times are seconds from the JSON report (`endTime - startTime`, case time only). Both runs used the same databases without a reset, which grew from 113 to 148 MB in between.

| file | before s | before tests | after s | after tests |
|---|---|---|---|---|
| packages/server-admin/test/restore/swap.test.ts | 12.9 | 11 | 12.8 | 11 |
| tools/tenant-restore/test/cli.test.ts | 10.5 | 23 | 11.0 | 23 |
| packages/server-admin/test/restore/auth.test.ts | 6.5 | 20 | 8.2 | 20 |
| packages/server/test/isolation/tenant-restore.test.ts | 5.9 | 10 | 6.5 | 10 |
| packages/server-admin/test/restore/source.test.ts | 5.7 | 9 | 5.9 | 9 |
| packages/server-admin/test/restore/procedures.test.ts | 5.7 | 10 | 5.8 | 10 |
| packages/server-admin/test/restore/dry-run.test.ts | 5.5 | 11 | 5.9 | 11 |
| packages/server-admin/test/restore/guards.test.ts | 5.5 | 19 | 6.4 | 19 |
| packages/server-admin/test/restore/other-tenants.test.ts | 5.2 | 3 | 5.5 | 3 |
| packages/db/test/restore/functions.test.ts | 2.0 | 22 | 2.1 | 22 |
| packages/server-admin/test/restore/access-review.test.ts | 1.4 | 2 | 1.8 | 2 |
| packages/db/test/snapshot.test.ts | 1.4 | 11 | 1.3 | 11 |
| packages/db/test/snapshot-fake.test.ts | 1.0 | 6 | 0.7 | 6 |
| packages/server-admin/test/restore/request-audit.test.ts | 0.1 | 1 | 0.1 | 1 |
| packages/db/test/restore/runs-table.test.ts | 0.1 | 3 | 0.1 | 3 |
| packages/server-admin/test/restore/neon.test.ts | 0.1 | 19 | 0.1 | 19 |
| packages/server-admin/test/restore/outside.test.ts | 0.1 | 8 | 0.1 | 8 |
| tools/tenant-restore/cli-read.test.ts | 0.0 | 3 | 0.0 | 3 |
| sum | 69.5 | | 74.1 | |

The reporter's per-file times, which include hooks, before → after: swap 16.1 → 16.3, cli 13.0 → 13.9, other-tenants 8.8 → 9.3, auth 8.9 → 11.6, isolation/tenant-restore 8.8 → 10.2, dry-run 8.2 → 9.1, guards 8.2 → 9.4, procedures 8.1 → 8.6, source 8.4 → 9.1, access-review 4.9 → 5.8, snapshot 4.4 → 4.5. `pnpm test` overall went from 658 s to 679 s. On the same growing database and this shared 4-CPU machine, the difference is within run-to-run noise. The change saves serial round trips, not much wall time.

Ten slowest files, before (JSON seconds, tests): builder-grants 44.3 (27), jobs/tenant-drain 32.2 (1), isolation/procedures 32.0 (332), jobs/worker 28.3 (7), records/index-plan 26.5 (85), workflows/permissions 24.1 (21), permissions/matrix/part-03 24.1 (602), isolation/platform-api 23.5 (315), records/index-fill 15.9 (8), jobs/schedules 14.7 (8).
After: builder-grants 44.2, isolation/procedures 33.4, jobs/tenant-drain 32.6, jobs/worker 30.0, permissions/matrix/part-03 27.0, records/index-plan 26.9, workflows/permissions 24.5, isolation/platform-api 23.6, jobs/schedules 14.8, records/index-fill 14.6. Test counts are the same. None of these files belongs to this track.

Changes per file (test counts before → after):

- `packages/server-admin/test/restore/swap.test.ts` (11 → 11): staff and five tenants are seeded side by side; the five tenants' fills before and after the capture run side by side.
- `packages/server-admin/test/restore/auth.test.ts` (20 → 20): staff and five tenants are seeded side by side.
- `packages/server-admin/test/restore/dry-run.test.ts` (11 → 11): staff and four tenants are seeded side by side.
- `packages/server-admin/test/restore/guards.test.ts` (19 → 19): staff and five tenants are seeded side by side. `late` is still seeded after the capture.
- `packages/server-admin/test/restore/other-tenants.test.ts` (3 → 3): A first, then staff, B and the shared user side by side; the A and B setup blocks before and after the capture run side by side; `drive` polls every 200 ms with the same 66 s total wait. The fingerprint, the scratch layout and its clean-up are unchanged.
- `packages/server-admin/test/restore/procedures.test.ts` (10 → 10): `drive` polls every 200 ms with the same 44 s total wait.
- `packages/server/test/isolation/tenant-restore.test.ts` (10 → 10): A's and B's rows are seeded side by side per table. It now also waits until the restore point (capture + 1 s) has passed before making the after-point changes; see Deviations.
- All other owned files (counts as in the table) are unchanged.

## Done when

1. **Timed `pnpm verify`, at most 850 s, fresh and after one verify; counts unchanged.**
   - Fresh databases, after resetting by dropping `erp_test`, `erp_test_platform`, `erp_test_tenant` and `erp_test_tenant_b` with `with (force)`, then `pnpm db:setup`, `pnpm db:migrate --target test` and `pnpm db:migrate --target split`: the run printed `RESULT 0 813`, with `Test Files 678 passed | 15 skipped (693)` and `Tests 25478 passed | 25 skipped (25503)`.
   - After one verify: `RESULT 0 812`, with the same counts.
   - Owned files' test counts are equal before and after (table above).
2. **Restore folders pass.** `pnpm test packages/server-admin/test/restore packages/db/test/restore packages/db/test/snapshot tools/tenant-restore packages/server/test/isolation/tenant-restore.test.ts` exited 0 with `Test Files 18 passed (18)` and `Tests 191 passed (191)` in 41 s. This was run after the last code change.
3. **KR commands pass.** All were run after the final verify pair:
   - `pnpm test packages/server-admin/test/restore/other-tenants.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts` exited 0 (`3 passed`, `18 passed`).
   - `pnpm test:split` of the same three files exited 0 (`3 passed`, `19 passed`).
   - `pnpm rehearse:tenant-restore --gate` exited 0 (`rehearse:tenant-restore ok 20000 records, 60 files, dry 3.0 s, real 6.5 s, swap 492 ms, total 20.5 s`).
   - `pnpm kpi:k1 --gate` exited 0 (`K1: 0 leaks (1127 cases, 0 failed; tenant tables covered 40 of 40; tenant procedures covered 88 of 88; tenant jobs covered 16 of 16)`).
4. **`git diff` touches only owned paths.** `git status --short` lists the six `packages/server-admin/test/restore/*.test.ts` files above, `packages/server/test/isolation/tenant-restore.test.ts` and `docs/DECISIONS.md`. `autobuild/state.json` was already modified before I started, and I did not touch it.
   - No assertion, case, tenant, row or database was changed or removed.
   - No timeout or limit was raised: the `*_MS` constants, `vitest.config.ts` and `suites.json` are untouched.
   - No `retry` was added, and no test was moved out of `pnpm test`.
5. **No leftover databases; decision line written.** `select datname from pg_database where datname like 'erp_rst%' or datname like 'erp_trst1%'` returns no rows. The `- TRST1S12aa:` line is appended to `docs/DECISIONS.md`.

Other failures: none from another track. `F-14-logo-only.test.ts` passed in every run. My first verify on fresh databases (800 s, exit 1) failed in an owned test, `packages/server/test/isolation/tenant-restore.test.ts:555`: "the auth phase for A deletes no member, invitation or session of B…" got `invitationsRemoved.length` 0 where 1 was expected. I fixed it as described under Deviations, reset the databases again and repeated the pair above.

Deviations:
- The brief expects shared captures and reused scratch databases. The files already had both (one capture per file, one scratch layout per file), so the gain came only from running seeding side by side and from shorter polling. Run copies, and the `pg_dump` behind each capture of the whole test database, are product code (`tools/tenant-restore/capture.ts`, `packages/db/src/snapshot-fake.ts`) and frozen. I left them alone.
- Test correction in `packages/server/test/isolation/tenant-restore.test.ts`. The file restores to the point `takenAt + 1 s` and assumes the capture takes longer than that. On freshly reset 12 MB databases the capture finished sooner, so the invitation made "after the capture" had `created_at` at or before the point and was not removed. After the capture, the test now waits until the point has passed (a 25 ms poll, at most about 1 s) before it makes the after-point changes. The assertion is unchanged; the test now sets up what it always meant to. This race is independent of my seeding change.

Skipped: none. No live check is involved.

UI: none. The step builds no screen.
