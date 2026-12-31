STATUS: DONE

TAS9S05 "What the model gets": `fileForModel` and `attachmentForModel` in `packages/server/src/assistant/files/for-model.ts`, exported from `assistant/files/index.ts` together with `FileForModel`, `registerFileReader`, `FileReader` and `FileContent`.

Verify: exit 0 in 1558 s

Done when:

1. `pnpm test packages/server/test/assistant-files`: exit 0, `Test Files 7 passed (7)`, `Tests 108 passed (108)`, 15 of them in the new `for-model.test.ts`. This was one run, with `ASSISTANT_FILES_KPI=1` and `--reporter=default` (without that option the console lines of passing tests are not shown here); the same tests without the variable passed inside the full verify. No other command ran beside it, but the seven files of the folder run in parallel. Printed:

KTAS9C whole p95 50.5 ms (photo of 1.5 MB)
KTAS9C whole p95 35.9 ms (text of 1 MB)

   The target is 300 ms. Both times are `attachmentForModel` on the local object store, 50 runs each; the text includes one `lines` call.
2. `pnpm check:db-access`: `db-access ok: 4262 files outside packages/db`. `pnpm check:imports`: `imports ok: 3788 files, 18312 imports`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them only three lines were added to `docs/DECISIONS.md`; the full verify ran on the final files (`.tmp/tas9/verify-TAS9S05.log`).

What the tests prove:

- Who gets which file: 8 cases for `fileForModel` and 19 for `attachmentForModel`, each for owner, colleague, a role that hides the field, a role that cannot read the record, and another tenant. Expected values are written by hand. The contexts are those the API's request path built. Each attachment case is also asked of `files.download` as the same caller and agrees. A refused call reads nothing from the store.
- A missing feature, a support session, a read-only and a live preview: `NotFoundError` from both functions, no read. The missing feature is tested by taking the key out of a context the API built.
- Hostile names and lines: exactly one closed block per page. Slices: every line once by following `next`, never over 8,000 characters, with 2,000-character lines and 255-character names.
- `attachmentForModel` leaves every table with a `tenant_id` in schema `tenant` unchanged for that tenant (count and hash of all rows). Platform tables were not compared, because other test files write to them at the same time.

Deviations:

- `TAG_CHARS` in `limits.ts` (TAS9S03) got the word `export`, so that a name loses the invisible tag characters by the same pattern as a line.
- The name also loses U+2028 and U+2029 and is cut at 255 characters, so one line always fits a slice and `next` always goes on.
- A file with lines whose content type is neither text nor table is a `document` in `fileForModel`. A file without a hash because its original is gone is `damaged`. These choices and the handling of odd numbers are in `docs/DECISIONS.md`.
- The product cannot move an attached file to another field (`claimFiles` refuses a held file), so the test moves the value and the file row by SQL. It also covers a value and a row that name different fields.
- PostgreSQL keeps no lone half of a surrogate pair, so for hostile names the test changes the name in the rows the context reads.
- No reader gives several pages yet, so the test registers one of its own.

Skipped: none.

Rule 14: no search was needed, this is platform-specific code; no package added, no file copied. Reused: `fileForDownload`, `ownFile`, `mayUseFiles`, `readStored`, `storedSha256`, `cutPicture`, `neutral`, `UNSAFE_CHARS`.

Rule 16: no screen built, nothing for `autobuild/UI_DEFERRED.md`.

For the track session:

- For TAS2: photos attached to records never passed `prepareFile`, so an ordinary phone photo (4032 by 3024, or turned) ends as `picture_too_large` or `picture_turned` from `attachmentForModel`. Offer to open the photo and send it to the assistant again.
- For TAS2: without an object store both functions can throw `FilesNotConfiguredError`; it is not a `NotFoundError`.
