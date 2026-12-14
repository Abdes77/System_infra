# TRST1S11b · Rehearsal pnpm rehearse:tenant-restore at 20,000 records (KR4)

## Outcome

A rehearsal on a realistic tenant times the restore and checks KR1 and KR2 once more, so the
owner knows a restore of a real customer finishes in minutes (KR4: real run at most 120 s, swap
at most 10 s).

- `tools/rehearse/tenant-restore.ts` and the script
  `"rehearse:tenant-restore": "tsx tools/rehearse/tenant-restore.ts"` with `[--log] [--gate]`:
  - target `rehearsal` (`erp_rehearsal`), dropped and rebuilt on every run as
    `tools/rehearse/restore.mjs` does (never at the same time as `rehearse:upgrade` or
    `rehearse:restore`);
  - seeds `acme` with 20,000 records (reuse the seeding of `tools/perf/seed.ts` or `pnpm seed`;
    read them first), files and members, and `globex`;
  - captures with `captureFakeSnapshot` (tag `rehearsal`), changes both tenants, switches the
    feature on for `acme`, previews and starts a restore of `acme` with the command's code
    (`main(argv)` of `tools/tenant-restore/cli.ts`, a staff owner);
  - checks KR1 (every row not of `acme`, every schema, unchanged: key, `xmin`, `md5`; only the
    run rows and their staff audit rows new) and KR2 (acme's `restore` tables equal the capture,
    the configuration as TRST1S11a compares it); times the real run and the swap (the run's
    `report.swap.ms`);
  - prints one line per check and a last line `rehearse:tenant-restore ok|FAIL ...` (counts and
    times only); drops its captures and copies at the end, also after a failure;
  - `--gate`: exit 1 when KR1, KR2 or KR4 misses; `--log`: rows for KR1, KR2 and KR4 appended to
    `docs/KPI_LOG.md` (date, step, KPI, reading, note) and the readings written to
    `autobuild/kpi.json` with `writeReading` of `tools/kpi/lib.mjs`.
- The rehearsal measures; it does not change the restore. If KR4 misses, report the reading and
  where the time goes (per phase, from `report.durations`); do not change the engine here.

## Read

- `docs/design/part-38.md` section 9 (the rehearsal)
- `tools/rehearse/restore.mjs`, `tools/rehearse/lib.mjs`, `tools/perf/seed.ts` (head)
- `tools/kpi/lib.mjs` lines 1-60, `tools/checks/kpi-log.mjs`
- `tools/tenant-restore/cli.ts` (exports), `tools/tenant-restore/capture.ts`
- `packages/server-admin/test/restore/other-tenants.test.ts` (the fingerprint to reuse in spirit)

## Owns

- `tools/rehearse/tenant-restore.ts`, `package.json` (one script)
- `docs/KPI_LOG.md` (rows appended by the run), `autobuild/kpi.json` (readings)

## Do not change

- The restore's code (engine, stage, swap, auth, procedures, job, `packages/db` restore and
  snapshot files, the command's logic), every test, frozen files, migrations, `tools/kpi`.

## Done when

- `pnpm verify` exits 0
- `pnpm rehearse:tenant-restore --gate --log` exits 0 (run it in the background: it takes minutes)
- `node tools/checks/kpi-log.mjs KR4` exits 0
- `package.json` has `"rehearse:tenant-restore"` running `tools/rehearse/tenant-restore.ts`
- no `erp_rstcap_...`, `erp_rstrun_...` or `erp_trst1_...` database is left

## Out of scope

- Changing the restore to meet KR4 (a missed reading is reported, and the chain decides).
