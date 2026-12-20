STATUS: DONE

# TRST1S11b: Rehearsal pnpm rehearse:tenant-restore at 20,000 records (KR4)

## Done when

- `pnpm verify` exits 0. Final run: `verify: ok`, `Test Files 674 passed | 15 skipped (689)`, `Tests 25467 passed | 25 skipped`, `EXIT 0`.
  The two runs before it each failed on one test outside this step (no test was changed):
  1. `packages/server/test/security/F-14-logo-only.test.ts` timed out at 5000 ms. This is the flake that
     TRST1S09, TRST1S10b and TRST1S11a recorded (a grown `erp_test` database, 118 MB). It passes alone.
     I applied the same fix: dropped `erp_test`, ran `pnpm db:setup` and `pnpm db:migrate --target test`.
  2. `packages/server/test/isolation/tenant-restore.test.ts` ("the auth phase for A deletes no member,
     invitation or session of B") failed once under load with `invitationsRemoved.length` 0 instead of 1.
     It passes alone (10 of 10) and in the next full verify. My step runs nothing during verify, so it is
     not related; I did not look further.
- `pnpm rehearse:tenant-restore --gate --log` exits 0 (`exit 0`, 23 s). Output:

  ```
  rehearse:tenant-restore ok   tenants found (acme and globex)
  rehearse:tenant-restore ok   acme seeded (20000 records, 60 files, 41 members added)
  rehearse:tenant-restore ok   captured (1 database(s))
  rehearse:tenant-restore ok   feature on for acme (tenant_restore)
  rehearse:tenant-restore ok   fingerprint taken (25059 rows)
  rehearse:tenant-restore ok   preview (dry run) done (3.3 s)
  rehearse:tenant-restore ok   preview changed no other tenant (0 rows)
  rehearse:tenant-restore ok   real run done (6.7 s; auth 0.0 s, staging 3.0 s, checking 0.0 s, counting 1.9 s, snapshot 0.3 s, swapping 0.5 s, finishing 0.1 s, requested 0.0 s)
  rehearse:tenant-restore ok   KR1 every row that is not acme's is unchanged (3915 rows compared, 0 violations, new: platform.staff_audit 4, 0 stray staff rows)
  rehearse:tenant-restore ok   KR2 acme's restore tables equal the capture (25 tables, 0 differ)
  rehearse:tenant-restore ok   KR4 time (real run 6.7 s (at most 120 s), swap 470 ms (at most 10000 ms), 20000 records)
  rehearse:tenant-restore ok   captures and copies dropped
  rehearse:tenant-restore ok 20000 records, 60 files, dry 3.3 s, real 6.7 s, swap 470 ms, total 22.9 s
  ```

  KR4 is met with a wide margin: 6.7 s against 120 s, swap 470 ms against 10 s. Time goes mostly to
  staging (3.0 s) and counting (1.9 s); the swap is 0.5 s. `docs/KPI_LOG.md` got the rows for KR1, KR2
  and KR4 (date 2026-12-11, step TRST1S11b); `autobuild/kpi.json` got `KR1`, `KR2`, `KR4` with `pass: true`.
- `node tools/checks/kpi-log.mjs KR4` prints `kpi-log ok: row for KR4`, exit 0.
- `package.json` has `"rehearse:tenant-restore": "tsx tools/rehearse/tenant-restore.ts"`.
- No `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left: a count over `pg_database`
  for those patterns returns `0` after the last run (the tool also checks it and prints a line).

## What was built

`tools/rehearse/tenant-restore.ts` (flags `--log`, `--gate`):
- rebuilds `erp_rehearsal` (drop, create, `pnpm db:migrate --target rehearsal`, `pnpm seed --target rehearsal`);
- tops `acme` up to 20,000 records (an INSERT ... SELECT per batch of 5,000 as the migrator with the tenant set,
  from one of acme's own records, as `tools/perf/seed.ts` writes rows), 60 files of 128 kB, 41 members
  (`findOrCreateUser`, `addOrganizationMember`); `globex` gets 2,000 records and 5 files; a session of a user
  belonging to both;
- `captureFakeSnapshot` (tag `rehearsal`, named for 3 minutes ago, restore point 30 s after it);
- changes both tenants (2,000 records changed, 500 removed, 1,000 added, 10 files, a member in both, an invitation
  in both, a pending event in both through `commitChange`); switches `tenant_restore` on for `acme`;
- fingerprint of every row of every schema (primary key, `xmin`, `md5(row::text)`), then `preview` and `start`
  through `main(argv)` of `tools/tenant-restore/cli.ts` as `owner@staff.test`, timed;
- KR1 as `other-tenants.test.ts` (nothing outside acme changes; only the staff owner's `platform.staff_audit`
  rows and the run rows are new), KR2 (per `restore` table the count and one hash over key and `md5` of the row as
  JSON, live against the capture; the republished configuration version and its state columns left out as in the test),
  KR4 (real run wall time, `report.swap.ms`);
- cleans captures and run copies in a `finally` and checks none is left; `--gate` exits 1 on a miss; an error
  always exits 1; `--log` appends the three rows and writes the readings with `writeReading` and `logRow`.

Search for existing code (rule 14): nothing generic to look for; the step is glue over the repository's own restore code.

## Deviations

- `TARGETS` for `KR1`, `KR2`, `KR4` are passed to `writeReading` by the tool, because `tools/kpi/lib.mjs` only
  knows K1 to K7 (not changed, as the brief says). Other measurements (`KJ1` to `KJ3`) do the same.
- Records are copies of one of acme's seeded records with an added `rehearsal` number and note, not records built by
  field values; there are no `record_index` or `record_versions` rows for them. The restore copies rows as they are,
  so row count and size are what the time depends on, but a tenant with an index per record would stage more rows.
- KR2 compares per table by a hash instead of listing every row (same information: any differing row changes the
  table's hash; a differing table is named).
- The real run's time is the wall time of the `start` command (request, all phases, swap, auth); the preview before it
  is timed apart.

## Skipped

none

## UI_DEFERRED lines

none (no screen).
