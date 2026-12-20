# Review of TRST1S11b

## Problems found

1. **`--gate` had no effect (medium).** Every KPI check went through `check()`, which set
   `failed`. Because the exit code was `failed || (gate && !ok)`, a missed KR1, KR2 or KR4 exited
   1 with or without `--gate`. The brief says `--gate` is what turns a miss into exit 1, and the
   other KPI tools (`tools/kpi/jobs.mjs`, `fleet.mjs`, `device.mjs`) exit 0 once they have measured.
   Changed: KPI checks are marked `kpi` and no longer set `failed`. `failed` now means only that the
   rehearsal itself broke, for example a setup step, the preview or the cleanup. The exit code
   comes from an exported `exitCode({ failed, gate, met })`. The last line still prints `FAIL`
   when a reading misses.
2. **The script could not be imported for a test (low, needed for fix 1).** Flag parsing,
   `Object.assign(process.env, env)` and `main()` ran at import time. Importing the file would
   have switched the caller's database environment to `rehearsal`. These now run only under
   `isMain(import.meta.url)` from `tools/kpi/lib.mjs`. Running the script with a wrong flag still
   prints the usage line and exits 1, so `isMain` works under tsx.
3. Test added: `tools/rehearse/test/tenant-restore.test.ts` covers the exit code (gate and no
   gate, met and missed, a broken rehearsal) and the KR1 `compare`: A's rows are ignored, new rows
   in the allowed tables are counted, and a row of another tenant that changed, was removed or was
   added is a violation.

## What I checked and left as it is

- KR1 matches `other-tenants.test.ts`: same allowed tables, same check for stray staff rows,
  every schema fingerprinted, tenant id checked against a regex before it is put into SQL. KR2
  compares each `restore` table by count and hash. The republished config version is left out as
  in the test, and TimeZone is set to UTC on both sides. KR4 uses `report.swap.ms`.
- Captures and run copies are dropped in a `finally` block. No `erp_rstcap_`, `erp_rstrun_` or
  `erp_trst1_` database is left (count 0).
- `docs/KPI_LOG.md` has rows from two builder runs, which is fine because the file only gets
  appended rows. `autobuild/kpi.json` holds the later run (7.3 s). The builder's report quotes the
  first run (6.7 s). The numbers differ but both are honest readings.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs nothing. No frozen contract file,
  restore engine file or `tools/kpi` file changed.

## Commands run after the fix

- `pnpm rehearse:tenant-restore --gate`: exit 0. Real run 6.4 s, swap 495 ms, 20,000 records,
  KR1 0 violations, KR2 0 of 25 tables differ. I left out `--log` so no third set of rows was
  added.
- `node tools/checks/kpi-log.mjs KR4`: `kpi-log ok: row for KR4`.
- `pnpm verify`: `verify: ok`, 675 test files passed, exit 0.
