STATUS: DONE

# TIMPS1S05 · Uploads of source files

Verify: exit 0 in 1643 s
Added to verify: 4.9 s

One whole run, after the last change of code: `Tests 52120 passed | 48 skipped`, no failed file. It again takes longer than the
1,150 to 1,370 s the brief names, as in S04; I did not look into why.

## Done when

1. `pnpm test packages/server/test/intake/uploads.test.ts`: run as `pnpm exec vitest run` on the same file, `Tests 15 passed (15)`, and
   passed again in the whole run. With the local store it covers
   - each refusal of `start`: type (also `.csv`, `a.constructor`, `a.__proto__`), size, 20 sources, no store, a closed or removing project;
   - wrong size, wrong hash, a wrong hash with a store that gives none, bytes never sent: `file_content`, source and file `failed`, bytes gone,
     and the right bytes put late change nothing;
   - completed twice, and three times at the same moment, for a good and for a missing file: one change is written;
   - a file removed within the hour (`failed`, bytes gone, `deleted_at` null), after it (`deleted_at` set), and with a store that fails;
   - the quota at its edge: enforced, the last byte fits and one more is `402`; observed, it is taken and `over.storage.bytes` counted once;
   - `remove` with a stage (its tables `stale`, those of another source not, preview cleared) and with a queued, running and paused run;
   - `addSource`: every refusal, the project of another person and of another workspace, and a store that does not take the bytes;
   - the file name searched for in audit, outbox, change feed, `file_objects` and every console line of this file's tests: absent.

   With the lock of the project's row taken out of `start`, the test of two starts for the 20th place failed in 3 of 3 runs; the
   lock was put back.
2. `node autobuild/steps/timps1-gate.mjs cases 1 10 16`: `timps1-gate cases: ok`, exit 0. In the whole run all 40 tests of
   `isolation/intake.test.ts` passed: 19 of case 1, 6 of case 10, 11 of case 16.
3. `pnpm test packages/server/test/files packages/api-contract packages/server/test/isolation/procedures.test.ts
   packages/server/test/billing-stage`: `Test Files 24 passed (24)`, `Tests 1190 passed (1190)`.
   `node tools/checks/quota-sites.mjs`: `quota-sites ok: 5 quota sites carry their meta.quota`, exit 0.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last change of code.
   `timps1-gate fences`: ok.

## Built

- `packages/server/src/intake/uploads.ts`: `SOURCE_TYPES`, `startSource`, `completeSource`, `removeSource`, `addSource`, `dropSourceFile`,
  `removeSourceBytes`.
- `packages/server/src/intake/store.ts`: `sourceOfProject`, `projectOwner`, `refuseUnlessOpen`; `refuseActiveRun` and `change` are now exported.
- Contract and handlers of `intake.files.start|complete|remove`, the `storage.bytes` line of `QUOTA_SITES`, three isolation inputs, the
  mounted cases `uploads`, a row in docs/ARCHITECTURE.md section 10, six `- TIMPS1S05:` lines in docs/DECISIONS.md.

## For the reviewer

- Every query on `tenant.file_objects` that I found behind a procedure or route taking a file id asks for a kind other than
  `intake_source`. The answers of `intake.files.*` and `projects.get` hold no file id.
- One way out I found by reading and did not test: the staff archive of a workspace (`packages/server-admin/src/procedures/export.ts`)
  takes the bytes of every file whose `deleted_at` is null, whatever its kind, so source files too. It takes no file id, and
  docs/HOWTO.md says it covers every kind. Not this step's to change.
- The quota is measured, not reserved, as for attachments: a file counts once it is complete and the next measurement ran. Several uploads
  started before that can together pass the limit.
- When the storage is already full in `observe`, one `start` counts `over.storage.bytes` twice: in the request path and in `checkQuota`.

## For the later steps S06a and S10a

A file goes in two calls, not one: `dropSourceFile(tx, fileId, 'failed' | 'infected')` inside the commit, then
`removeSourceBytes(db, actor, fileId)` after it. The second never throws, answers whether it set `deleted_at`, and may be called again:
it is all that the sweep's "bytes left" needs. `dropSourceFile` does not touch the source's own row.

For the chain session: `files.uploadStart` (`packages/server/src/procedures/files.ts`) counts every `uploading` row of the user towards its
50, whatever the kind, so up to 20 open source uploads a project count there too. It should ask for `kind = 'attachment'`. Left as it is:
the file is not this track's.

## Rule 14

Nothing searched: the step is platform-specific. Used: `cleanFileName`, `extensionOf`, `UPLOAD_LINK_SECONDS`, `objectStore`, `checkQuota`,
`intakeLimitsOf`, `scrubError`, and `createHash` of Node.

## For autobuild/UI_DEFERRED.md

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TIMPS1 | TIMPS1S05 | Put export files into a project: choose, hash in the browser, send to the link, complete; show state and error of each; remove one | `intake.files.start`, `intake.files.complete`, `intake.files.remove`, `intake.projects.get` |

## Deviations

- `dropSourceFile` is two functions (above), since only the caller knows when its commit is through.
- `file_objects.name` holds `intake_source`, not the customer's file name: those rows are never deleted, and the brief lets the name stand
  in `intake_sources.name` only.
- A third event, `intake.file.bytes_removed { fileId }`, beside the two of design 4.5: a file whose project is gone has no project to name.
- Refusals the brief does not name: `project_closed` and `project_removing` for `start`, an open upload's `complete` and `addSource`;
  `project_removing` for `remove`, which works in a closed project.
- `addSource` with an actor that has a person takes only that person's project.

Skipped: none.
