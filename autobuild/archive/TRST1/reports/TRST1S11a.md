STATUS: DONE

# TRST1S11a: Integrate: other tenants untouched on both layouts, through the app and the command

## Done when

- `pnpm verify` exits 0. Final run: `verify: ok`, `Test Files 674 passed | 15 skipped (689)`, `Tests 25467 passed | 25 skipped`, total time **13 min 51 s** (`real 13m50.993s`, exit 0).
  The two runs before it each failed on one test outside this step:
  `packages/server/test/security/F-14-logo-only.test.ts` hit the 5000 ms timeout and passes alone
  (3/3 in 7.1 s). This is the flake already recorded in `TRST1S06.review.md`, `TRST1S09.md` and
  `TRST1S10b.review.md`, and the cause is the same one TRST1S09 found: the local `erp_test` database
  had grown to 216 MB. I used the same fix as TRST1S09: drop `erp_test`, run `pnpm db:setup` and
  `pnpm db:migrate --target test` (back to 12 MB). Verify then passed. No test was changed.
- `pnpm test packages/server-admin/test/restore/other-tenants.test.ts` gives `Tests 3 passed (3)`
  with `Duration 13.19s` (`real 0m13.974s`), well under the 120 s limit. The scratch database is
  created and migrated once in `beforeAll`, which takes about 2.3 s.
- `pnpm test:split packages/server-admin/test/restore/other-tenants.test.ts` gives `Tests 3 passed (3)`
  with `Duration 17.21s`. It uses three scratch databases: platform, `main` (A) and `b` (B).
- `pnpm test packages/server-admin/test/restore tools/tenant-restore` gives `Test Files 10 passed (10)`,
  `Tests 133 passed (133)`, 52 s. I also ran `pnpm test:split packages/server-admin/test/restore tools/tenant-restore packages/db/test/restore`,
  which gave `Test Files 12 passed (12)`, `Tests 158 passed (158)`.
- No `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left. A count over
  `pg_database` for those three name patterns returns `0`. The `afterAll` hook also checks this: the
  kit's leftovers must be `[]`, and none of the file's own `erp_trst1_` databases may remain.
- The report has the line `Plan changes needed:` (below).

## What was built

- `packages/server-admin/test/restore/scratch.ts`: `createScratchLayout(label)` copies the run's
  layout. It makes one scratch database per database named in the connection URLs
  (`erp_trst1_<one|split>_<ms>_<hex>_<n>`, owner erp_migrator, created as the local superuser) and
  migrates them once with `pnpm db:migrate`, using every URL pointed at its scratch copy. Variable
  names are not spelled out, so the db-access check is satisfied. Scratch databases of a killed run
  (older than 15 min) are dropped. `drop()` removes the file's own databases. `psqlRows` reads rows
  as the local superuser, so no policy applies.
- `packages/server-admin/test/restore/other-tenants.test.ts` sets up:
  - tenants A and B (under split, B is in `b`, through `createTestTenant` + `provisionOrganization`);
  - a shared user who is a member of both, with a session in each;
  - a staff owner;
  - a row in every restore and kept table (files and file_objects among them) and pending events
    in both tenants;
  - a fake capture with tag `admin-restore-others-<layout>`;
  - after the capture: more rows and events in both, a newcomer member of both, and an invitation
    in both;
  - the feature switched on for A with `overrides.setFeature`.

  After all of this it takes a fingerprint of every row of `tenant`, `jobs`, `meta`, `pgboss`,
  `platform`, `auth` and `staff` in every database. Each row is keyed by its primary key, or by
  `md5` plus an occurrence counter when the table has none, and records `xmin` and
  `md5(row::text)`. The test then runs three cases:
  1. **Admin app:** `adminTestApp` with an injected owner session. It calls
     `tenantRestore.preview`, then the jobs harness drains A's jobs with only
     `staff.tenant_restore.run` registered and no worker. Then it calls `tenantRestore.start` and
     drains again.
  2. **Command:** A is changed first, then `main(argv)` of `tools/tenant-restore/cli.ts` runs
     `preview` and then `start --confirm-access-changes` on the same environment.
  3. **Self-check:** it changes a row of B (a record and a session) and rows of A. The comparison
     reports exactly B's two tables. This shows the comparison can fail.

  After each run, every row that is not A's must keep its key, `xmin` and `md5`. A row is A's if
  `tenant_id`, `organization_id` or `reference_id` holds A, or if it is a `pgboss` row whose data
  names A. The only new or changed rows that are not A's must be in `platform.tenant_restore_runs`
  or `platform.staff_audit`, and every new staff log row must be the owner's and about A. A's
  restore tables must equal the capture (KR2), using the republished config version from the
  `tenant.restore.applied` entry. The newcomer must keep B and lose A, and the shared user must keep
  both.
- `packages/server-admin/test/live/restore-neon.live.test.ts`: adds the dry run of tenant number
  one (the oldest tenant, requested by the oldest staff owner that is not banned, ten minutes back)
  through the engine with the Neon source, run to `done`. The branch is closed again at the end,
  which is safe to repeat. It is still skipped without `NEON_API_KEY`.
- `docs/HUMAN_TODO.md` 12.TRST1-1: one line changed. It now says the command also needs the admin
  tenant database URL, and that the dry run is of the oldest tenant and requested by the first staff
  owner.

## Seam fixes

- `tools/tenant-restore/cli.ts`: once the command was imported into server-admin's type program,
  `pnpm typecheck` failed with TS2719 on `parsed`. The annotation
  `ReturnType<typeof parseArgs<{ options }>>` types the positionals as `[]`, which does not match
  the real call with `allowPositionals: true` under that package's Node types. `parsed` is now
  typed from the call itself (`ReturnType<typeof parse>`). Behaviour is unchanged.
- No engine, job or source code needed a change: on both layouts the app and command flows leave
  every row of B, the shared users and the platform unchanged.

Deviations:
- The app writes its staff log rows with its default audit sink into `platform.staff_audit`, an
  allowed table. These are not collected in memory. The test checks that every new staff log row is
  the staff owner's and about A.
- I added a third case, the self-check of the comparison, to prove the fingerprint is not empty.
- `platform.tenants` and `auth.organization` of A count as "not A's" because those tables have no
  tenant column. They must stay unchanged too, which is stricter than the brief. Recorded in
  `docs/DECISIONS.md` (the TRST1S11a line).
- To make verify pass, I rebuilt the local `erp_test` database. This is local maintenance only, as
  TRST1S09 did.

Skipped:
- The live Neon dry run (`restore-neon.live.test.ts`) is skipped without `NEON_API_KEY`. Its entry
  is `docs/HUMAN_TODO.md` 12.TRST1-1. Command:
  `NEON_API_KEY=… NEON_PROJECT_ID=restless-cell-39913324 pnpm test:live restore-neon`, with the
  project's admin platform and tenant database URLs set.

Third-party code: none searched or copied. This step is platform-specific test code (rule 14 does
not apply).

UI deferred: none. This step builds no screen.

Plan changes needed: none. TRST1S11b reuses the fingerprint "in spirit". The helpers
(`fingerprintOf`, `compare`) live inside `other-tenants.test.ts` and are not exported. The
reusable parts are `createScratchLayout` and `psqlRows` in `packages/server-admin/test/restore/scratch.ts`,
which that brief may read. TRST1S12, TRST1S12a and TRST1S13 already name `other-tenants.test.ts`
and HUMAN_TODO 12.TRST1-1 as built.
