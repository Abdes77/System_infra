# Review of TIMPS1S05 · Uploads of source files

One defect found and fixed, one gap in a contract comment filled. No frozen contract file is in the step's diff or in this review's,
and no file was copied from elsewhere.

## Found and changed

1. **Medium: `addSource` could delete a good file.** The source stands in the project as `uploading` while the server writes its bytes.
   If the project's owner calls `intake.files.complete` on it after the bytes are stored and before `addSource` ends the upload, that
   call makes it `uploaded`. `addSource` then took its own "already ended" signal for a failure: it deleted the source and its bytes,
   and threw the internal error `Settled`. A collect could have been started on the file by then.
   Now a source that another call ended well is answered as added; one that ended `failed` is still taken back.
   Changed: `packages/server/src/intake/uploads.ts`. Test: "keeps the source when its person completes it before the server does" in
   `packages/server/test/intake/uploads.test.ts`; it failed with `Settled` before the fix and passes after it.
2. **Low: the contract comment of `intake.files.complete` named no `CONFLICT`.** An open upload can answer `project_closed`,
   `project_removing` and `files_not_configured`. Comment added in `packages/api-contract/src/contract/intake/files.ts`.

## What was run after the last change of code

| Command | Result |
| --- | --- |
| `pnpm verify`, whole | exit 0 in 1592 s; 52121 tests passed, 48 skipped, none failed |
| `pnpm test packages/server/test/intake/uploads.test.ts` | 16 of 16 passed |
| `node autobuild/steps/timps1-gate.mjs cases 1 10 16` | ok, exit 0 |
| `pnpm test packages/server/test/files packages/api-contract packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage` | 24 files, 1190 tests passed |
| `node tools/checks/quota-sites.mjs` | exit 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/timps1-gate.mjs verify TIMPS1S05`, `fences` | ok |

`.tmp/timps1-verify-TIMPS1S05.json` is the copy of this run, and the lines `Verify:` and `Added to verify:` of the step's report hold its
numbers. The other counts in that report (52120 tests, 15 in `uploads.test.ts`) are of the builder's run.
`timps1-gate added` compares with `HEAD`, which holds the new test file already, so it prints 0.0 s here; the 5.4 s were read from the
same copy, as the end minus the start of `uploads.test.ts`.

## Getting a byte back out (the brief's note)

By reading every use of `read`, `readRange`, `stat` and `signDownload` of the object store under `packages/*/src` and `apps/*/src`, and
the queries before them:

- `files.uploadComplete`, `pending`, `info`, `download`, the claim of a record save, the names in a CSV export and the images of a print
  all ask for `kind = 'attachment'`. `GET /api/files/:id` reads the kind `logo` only. A print download takes an output id, and
  attaching an output changes the kind of `print_output` only.
- The local download route takes a signed token, and only `signDownload` makes one; nothing signs one for a source file.
- The isolation cases of case 10 try the attachment procedures and `GET /api/files/:id` with real source files, and pass.
- The one way out is the staff archive of a workspace (`packages/server-admin/src/procedures/export.ts`), as the builder reported. It
  takes no file id, and docs/HOWTO.md says it covers every kind. Not this step's to change; I did not run it.

## Also checked by reading

- **Whose it is.** Every call asks for the caller's project first, and again under the lock; a source is looked up only inside it.
- **Races.** Starts for the 20th place, completes at the same moment, and complete against remove: the project's row is locked first, and
  the state is part of each update. Only the call that made a file `failed` removes its bytes.
- **The way out.** Status in the commit, then the bytes, `deleted_at` last and not within the hour, judged by the database's clock.
- **The name.** Not in audit, events, `file_objects` or log lines; the test looks for it in the rows themselves.
- **Deviations.** Two functions for `dropSourceFile`, the kind as the name of the file row, and the third event are sound and recorded.

## Observations, not defects of this step

1. **Low, as for attachments.** A link works for its 10 minutes after the file was removed or failed. Bytes put back then are not
   counted in `storage.bytes` and stay until the sweep of S10a, so that sweep must be in place before the feature is turned on.
2. **Low.** With the storage already full in `observe`, one `start` counts `over.storage.bytes` twice, as the builder reported. It
   follows from the brief asking for both checks.
