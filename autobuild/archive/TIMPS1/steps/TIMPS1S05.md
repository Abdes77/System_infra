# TIMPS1S05 · Uploads of source files

## Outcome

A person puts export files into their project. What arrives is exactly what was announced, counts against the
workspace's storage, and can never be used as an attachment or downloaded again. (Needs neither package.)

## Read

- autobuild/SPEC.md Q40.104; docs/design/part-40-core.md 4.3 (`intake.files.*`), C15, C16, sections 3 (`intake_sources`), 10 (TIMPU)
- packages/server/src/procedures/files.ts (the pattern: `uploadStart`, `uploadComplete`, `markFailed`),
  packages/server/src/files/detect.ts, packages/server/src/adapters/object-store.ts
- docs/HOWTO.md: "Store a file of a new kind", "Add a quota"; packages/server/src/limits/quota.ts
- packages/server/test/isolation/intake-cases/uploads.ts, packages/server/test/files/{procedures.test.ts,support.ts}

## Owns

- packages/server/src/intake/uploads.ts, packages/server/src/intake/store.ts (what a source needs)
- packages/api-contract/src/contract/intake/{files,index}.ts, packages/api-contract/src/quota.ts (`intake.files.start` in the
  `storage.bytes` list)
- packages/server/src/procedures/intake/{files,index}.ts
- packages/server/test/intake/uploads.test.ts, isolation-inputs/intake.ts, isolation/intake.test.ts (mount `uploads`),
  docs/ARCHITECTURE.md section 10 (row)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`.

## Interfaces

**`SOURCE_TYPES`** in `intake/uploads.ts`, the one list: per extension (`csv`, `tsv`, `txt`, `xlsx`, `vcf`, `json`, `zip`)
its media types and its reader, `{ mediaTypes: readonly string[]; reader: 'tables' }`; the type of `reader` is `'tables' |
'documents'`, so that TIMPU adds entries and nothing else here. The stored media type is the first of the entry. No
entry says how a file is read: that is the bytes' business at the collect (design 14.2).

**`intake.files.start|complete|remove`** as 4.3, feature `intake.core`, effect `change`, `start` with `quota:
'storage.bytes'` and, inside, `checkQuota(ctx, 'storage.bytes', size)` for the size itself.

- `start`: `ownProject`, open project, `cleanFileName`, extension (`VALIDATION` `file_type`), size 1 to `fileBytes` of
  `intakeLimitsOf(ctx.limits)` (`file_size`), at most 20 sources a project (`too_many`), `CONFLICT` `files_not_configured`
  without a store. In one `commitChange`: the `file_objects` row, kind `intake_source`, status `uploading`, the announced
  hash, `uploaded_by`; and the `intake_sources` row. The link lasts 10 minutes (`UPLOAD_LINK_SECONDS`).
- `complete`: size and hash compared with `store.stat` as `files.uploadComplete` does; no first bytes are judged. Where the
  store gives no hash, read the bytes and hash them, since nobody checks later. A mismatch: file `failed`, source `failed`
  with `file_content`, bytes removed, `VALIDATION` `file_content`. Else file `scanning` and source `uploaded`. **No** event of
  `files.scan`: that job asks for attachments only; the collect scans. A second call answers the state.
- `remove`: source row gone, its objects `stale`, `preview_run_id` cleared; `run_active` when a run is active; the file through
  `dropSourceFile`, in the same commit and after it.
- `dropSourceFile`: the one way a source file goes (also a mismatch here, `infected` in S06a, the sweep in S10a), in the order of
  `file-jobs.ts`: status `failed` (or `infected`) in the commit, so nothing can claim it; then the bytes; `deleted_at` **last**, and
  only when `created_at` is more than an hour ago, since the upload link may still put bytes back. Else, or when the store fails or the
  process dies, `deleted_at` stays null and the sweep removes the bytes again and sets it.
- `addSource(db, actor, { projectId, name, bytes, limits })`: a file the server holds, with every check of `start` (type, size,
  20 sources, the `storage.bytes` quota) and `store.write`; `limits` is the workspace's resolved limits, `Readonly<Record<string,
  number>>`, for `intakeLimitsOf` and `checkQuota`, handed in since a job has no request (`JobContext` has none). The source ends
  `uploaded`. Used by TIMPU; tested here.

A file name is the customer's text: it may stand in `intake_sources.name` and in the owner's answers, never in an audit
entry, event or log line (the file procedures do write it in their audit; this kind does not).

**Found while planning.** `files.uploadStart` counts every `uploading` row of the user, whatever its kind, towards its 50.
At most 20 open source uploads a project add to that. The file is not ours to change: leave it, and write the line for
`For the chain session:` in your report.

**Rule 14.** Upload, link, hash and name cleaning exist; write none again. Node's `crypto` for the hash.

## Done when

- `pnpm test packages/server/test/intake/uploads.test.ts` passes with the local store: each refusal; wrong size; wrong
  hash; bytes never sent; completed twice, also at the same moment; a file removed within the hour (status `failed`, bytes gone, `deleted_at` null) and after it; the quota at its edge in both modes of T06C; remove with
  a stage and with an active run; `addSource` with every refusal; the name absent from audit, outbox and logs
- `node autobuild/steps/timps1-gate.mjs cases 1 10 16` exits 0
- `pnpm test packages/server/test/files packages/api-contract packages/server/test/isolation/procedures.test.ts
  packages/server/test/billing-stage` passes; `node tools/checks/quota-sites.mjs` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Scanning and reading (S06a, S06d), removing abandoned uploads (S10a), a screen.

## Note for the reviewer

Try to get one byte of such a file back out, through every procedure and route that takes a file id
(`GET /api/files/:id` too).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S05.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S05` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S05` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
