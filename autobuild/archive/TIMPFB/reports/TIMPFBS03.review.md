# Review of TIMPFBS03: Keep, scan, drop

No changes needed.

## What I checked
- **Order of `keepBytes`, by reading:** nothing is written before the refusals; size and hash are set by the insert only; every status of step 2 is answered before a store call; a step 4 that changed no row answers and removes as the brief says. The loser of two inserts waits for the winner's commit and then reads its row.
- **`scanKept`, by reading:** bytes are compared before the scanner is asked, and hashed when the store gives no hash; the scanner is asked outside a transaction; the verdict names the status it leaves and `deleted_at is null`; the call that starts again after a lost update ends, because a status only moves on. A deleted row never answers `clean`.
- **`dropKept`, by reading:** bytes are removed only for ids the marking returned or that already had `deleted_at`, so never for a released file.
- **Boundaries:** every statement names workspace, kind and person; writes go through `commitChange`; audit rows and events hold no name and no bytes. No job handles the `files.kept.*` topics. Signatures match design 4.2.
- **Scope and licences:** only `keep.ts`, its test and build files changed. No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.
- **Tests:** I planted 8 single faults in `keep.ts`, one at a time (conditions dropped from the verdict, step 4 and the drop; the deleted-row answer; the `whole` flag; the late removal; the `failed` status of a dropped upload). `keep.test.ts` caught all 8. The file was restored and equals the commit.

## Commands
- `timpfb-checks.mjs cases green 59 61a 75 76 77b`: ok (197 tests), exit 0. `frozen`: ok. `scope`: ok.
- `timpfb-checks.mjs tests packages/server/test/kept-files/keep.test.ts`: ok (74 tests), exit 0.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok, exit 0 each. Typecheck took 0.4 s, so it was probably answered from its cache.
- The whole isolation file: 161 tests red, only in cases 60, 61b, 62, 63, 77a, 78, 79 and 80, which the brief leaves to TIMPFBS04 and TIMPFBS05.
- The full verify was not run: the brief forbids it in this step for the reviewer too, and it is red by design in those cases.

## For later steps (no fault of this step)
- When the store's write reports an error although the bytes arrived, and the file was dropped meanwhile, `keepBytes` passes the error on and the bytes stay under a deleted row. They are never served, and another `dropKept` with the id removes them. The job that calls these functions should repeat `dropKept` after such an error.
