STATUS: DONE

The restore rehearsal leaves the tables of `UNEXPORTED_PERSONAL_TABLES` (today `personal_users`) out of the compared counts, as it does `RECORDINGS_TABLE`, and checks that they are absent from the archive and its manifest. The list is imported from packages/db/src/tenant-tables.ts. No other assertion changed.

## Done when

1. `pnpm rehearse:restore` (run again after the format fix) exit 0. Its lines:
   - `rehearse:restore ok   no index table, voice recording or personal table left out is in the archive or manifest (record_index, record_index_v2, record_index_fields, records_copy_dirty, voice_recordings, personal_users)`
   - `rehearse:restore ok   manifest matches the live counts (146 tables)`
   - `rehearse:restore done`

   `pnpm rehearse:tenant-restore` exit 0. Last line: `rehearse:tenant-restore ok 20000 records, 60 files, dry 6.8 s, real 13.1 s, swap 1250 ms, total 55.5 s`
2. Planted fault: `manifest.counts['tenant.personal_users'] = 0` added for one run after the manifest is read in restore.mjs, then removed. Exit 1:
   `rehearse:restore FAIL no index table, voice recording or personal table left out is in the archive or manifest (record_index, record_index_v2, record_index_fields, records_copy_dirty, voice_recordings, personal_users)`
3. `node autobuild/steps/tup5-checks.mjs surface` exit 0: `tup5 surface: 231 path(s) changed by this track since 640ee88df or unlike main 6e466b920: none it must not touch, nothing of main lost, ...`
   `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (lint: the 58 warnings and 45 infos are not errors).

`pnpm verify` was not run (the brief's gate note: TUP5S09a runs it).

Deviations:
- The brief says to change TUP5-F7's state in the same line of autobuild/FINDINGS.md. `surface` refuses that ("a line that this track did not write was changed or removed in a shared document"). The old line stands unchanged and a new TUP5-F7 line after it says REPAIRED. I first edited the line in place, then took that edit back with `git checkout -- autobuild/FINDINGS.md` (the file had no other uncommitted change).
- The label of the absence check now names the personal tables.

Skipped: none.
