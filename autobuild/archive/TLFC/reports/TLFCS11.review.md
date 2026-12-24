# TLFCS11 review: the import's store

Two problems found and fixed, both in the bucket's delete (`tools/finder/store.mjs`, `removeLot`).

1. **Medium: a partly failed delete could look like success.** When a delete answer held one error that named a file
   sent and another that did not, both for a passing reason, only the named file was sent again. If that worked,
   `removeRelease` answered the full number although the other file had failed. Now the whole lot goes again unless every
   error names a file that was sent. Test: "sends the whole lot again when an error does not name its file".
2. **Low: more tries than the brief allows.** Failed requests and failed files were counted in two nested loops, so one
   lot could be sent up to 9 times. They now share one count of 3. Test: "counts failed requests and failed files of a
   delete together: three tries".

Tests also added, no fault found: `removeRelease('2026-12-17.0')` leaves `2026-12-17.01` as it was, in the folder and when
the bucket's list answers such a key.

## Checked, no change needed

- Way out of the prefix: every key passes one anchored pattern before anything is sent or opened; it matches what the
  five functions of `format.ts` build (zoom 8 to 14, tile range). The release prefix ends in `/`; listed keys outside it are left out.
- A list that is cut without a token is an error; a missing bucket is an error, not a missing file.
- `FILES_S3_*` is never read; production without `FINDER_S3_BUCKET` is an error; a bucket needs both key variables.
- Errors of the bucket hold the action, a name of letters only and the status; no message or cause.
- Folder and bucket agree on missing files, files over 4 MiB, hash and size. `.env.example` is right.

## Run after the changes

- `pnpm test tools/finder/test/store.test.ts tools/finder/test/import.test.ts`: 2 files, 57 tests passed.
- `node tools/checks/env-example.mjs`: ok. Biome on the two files: no fixes.
- `--only check`: exit 0. `--only typecheck`: exit 0 (it does not cover `tools/`).
- `--only lint`: **exit 1**, not from this step. Its error is in `tools/finder/.rv-net.mjs`, an untracked file that is not
  on this step's list and appeared during the reviews (probably another reviewer's scratch file). Left alone; it must be gone before
  the commit, then lint run again.
- Full verify not run, as instructed. The shared run was before these changes.
- Not proven: the behaviour of a real bucket (recording client only).

No frozen contract file changed.
