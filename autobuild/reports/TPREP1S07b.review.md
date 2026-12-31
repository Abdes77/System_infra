# TPREP1S07b review: The photos of a checklist

No fault found in the code. One test was missing and is added. The working tree is therefore no longer the one the builder's full verify saw: before my change `tprep1-checks.mjs report TPREP1S07b` exited 0, now it exits 1 ("the code is not the one the full verify saw"). I did not repeat the full verify, as the common page says; all eleven parts have to run again.

## Found and changed

1. **The limits were not proven for two links that send at once (minor: a missing test, the code is right).**
   - `addChecklistPhotos` takes the lock on the checklist itself; the tests of two calls at once went only through `holdChecklist`, the way of a person. With the lock taken out of `addChecklistPhotos`, all 29 tests of the file stayed green.
   - Added in `packages/server/test/checklists/photos.test.ts`: "keep to the limit of the point when two links send at once". Red in three of three runs without the lock, green with it. No product code changed.

## Checked, no change

- **Who may look and who may set aside**: both procedures begin with the person's own record store. The right to change is asked again in the transaction, with the record and the checklist held. Another company's checklist, an unknown one and one that may not be read are the same `NOT_FOUND`. A photo of another checklist or company is `unknown` in `photoLinks` and `NOT_FOUND` in `setPhotoAside`.
- **What is signed**: only a `clean` file that the checklist still holds, for 60 seconds, and only the picture types a browser shows.
- **Limits, locks, repeats**: counts are made under the lock on the checklist; the order is command, record, checklist, files; the same id is one photo; a command is for one photo.
- **Audit rows and events**: ids, keys, counts and versions; neither the reason nor a file name.
- **The deviations of the builder**: class `never` for `photoLinks` fits `files.download` and is the stricter choice; the file states in `checklists.get` are those of S04.
- **Count baseline**: I read the renames given with `--moves` for the matrix, cross-cutting, chat and admin tests; each is a new title of the same test or a moved border. The 173 of `packages/market` I only counted. The new test is not in the baseline yet.
- No frozen contract file changed, by the step or by me. No copied file, no dependency, no secret, no stub.

**Rules broken on purpose, one at a time** (beside the builder's four): photos of any checklist signed; the right to change not asked; set-aside photos counted for the point; the `most` ignored; a released file signed; the file type not asked; the first reason overwritten; the same command refused after the lock; the version not raised. The tests went red for each of the nine. The tenth, the lock by link, is the finding above. `photos.ts` is back as it was, compared byte for byte.

## Left as it is

- **A second command on a photo that was set aside already is not remembered**, since nothing is written. If its answer is lost and the checklist is locked before it is sent again, it is told `locked`, although the photo is set aside. That agrees with the brief ("until the lock, then `locked`") and nothing is lost.
- **The red run of `export-moved.test.ts`** in the builder's report: its cause is still not proven. I did not look into it; the step changed nothing in `packages/server-admin` or `packages/db`.
- No real S3 bucket was tried.

## Commands I ran

- Before my change: `tprep1-checks.mjs both` with the step's tests as in the builder's report (checklists, files, isolation, assistant, billing-stage, part-50, api-contract, i18n), exit 0 in 544 s; typecheck, lint and check, exit 0.
- After it: `packages/server/test/checklists` and `part-50.test.ts`, exit 0 in 42 s; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, exit 0.
