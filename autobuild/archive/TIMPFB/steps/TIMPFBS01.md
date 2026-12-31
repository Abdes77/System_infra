# TIMPFBS01: What exists

## Outcome
`autobuild/reports/TIMPFBS01.md` names, for each thing this track needs, the code of this repository it
uses, as `path:line` read by you today, so that no later step builds a second one (builder rules 14
and 15). No code changes.

## Read
- `autobuild/SPEC.md`; `docs/design/part-40-settings.md` section 4.2 (from
  `// packages/server/src/kept-files (TIMPFB)` to the end of the `fetchLink` paragraph) and cases 59 to
  63 and 75 to 80 of section 6; `docs/HOWTO.md`, "Store a file of a new kind".
- The files of the table below. Line numbers are from planning: check each.

## Owns
- `autobuild/reports/TIMPFBS01.md` only.

## The table to confirm (`Parts:`)
| Need | Existing code |
| --- | --- |
| type, name | `packages/server/src/files/detect.ts`: `DETECT_BYTES` :15, `ATTACHMENT_TYPES` :33, `extensionOf` :82, `nameFitsType` :89, `cleanFileName` :104, `detectType` :161 |
| bytes | `packages/server/src/adapters/object-store.ts`: `MAX_ATTACHMENT_BYTES` :30, `ObjectStat` :79, `ObjectStore` :96, `objectStore` :221 |
| scan | `adapters/scan.ts` `scanFile` :55; `jobs/file-jobs.ts` `SCAN_GIVE_UP_SECONDS` :48, `scanUpload` :220 (the pattern) |
| kind changes | `print/outputs.ts` `attachStart` :522, `attachUndo` :611; `packages/records/src/store/attachments.ts` `claimFiles` :55 |
| room | `limits/quota.ts` `STORAGE_BYTES` :62, `QuotaUsageCache` :103, `QuotaContext` :221, `quotaRefusal` :242; `usage-sweep.ts` `storageBytes` :69 |
| fetch | `adapters/egress.ts` `egress` :205, `setEgressForTests` :243; `packages/egress/src/types.ts` `EgressErrorCode` :49; `knowledge/crawl.ts` (how a caller uses the gate) |
| writes, ids | `commitChange` `packages/db/src/write-path.ts`; `Change` `packages/db/src/contract.ts:800`; `newId` of `@erp/db/id` |
| fakes | `packages/egress/src/testing.ts` (`createTestEgress` :37, `startTestServer` :137); `packages/server/test/files/support.ts` and `jobs-support.ts`; `packages/server/test/procedures/support.ts` `crmWorkspace` :93 |

## Differences between design and code to confirm (`Differences:`, one line each with `path:line`)
1. `files.uploadStart` counts a person's `uploading` rows of **every** kind, deleted ones too
   (`MAX_UPLOADING_PER_USER`): kept files left `uploading` would block the person's own uploads.
2. `detectType` wants a claimed type and judges the first 4,096 bytes.
3. `ObjectStat.sha256` is optional, and `files.uploadComplete` lets a missing hash pass.
4. The daily storage figure leaves `uploading` rows out, so `storageLeft` needs its own sum.
5. `quotaRefusal` has no parameter for a figure; it takes `QuotaContext.cache`.
6. `commitChange` needs at least one event.
7. After `releaseForAttach` a kept file and a hand upload have the same kind and status.
8. `files/complete.ts` and `files/system-file.ts` do not exist here (unmerged TINB2).

## Also answer
- `File kinds:` every place that lists or filters file kinds (`grep -rn "kind = '" packages/server/src
  packages/records/src tools`, `OBJECT_FILE_KINDS`, table constraints in
  `packages/db/migrations/tenant/0305_file_objects.sql`), and whether `intake_file` needs a line there.
- `Shared lists:` whether a new folder `packages/server/src/kept-files` or an unused export breaks a
  check of `tools/checks/index.json` or `.dependency-cruiser.cjs` (expected: no line needed).

## Rules of this step
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **Full verify.** Run last, in the background, when nothing under `packages/` changes any more (it takes 1,150
  to 1,370 s here), exactly so: `mkdir -p .tmp && { echo "start $(date +%s)"; pnpm verify; echo "exit $?"; } >
  .tmp/verify-TIMPFBS01.log 2>&1`. Wait for it in turns; run no other vitest and change no file meanwhile. Report
  `Verify: exit 0 in <seconds> s` only when the log ends in `exit 0`. The gate reads that line and the
  log, and refuses a log older than a changed file under `packages/`.
- A test that fails: caused by this track, repair it. Otherwise run its file alone, then the whole verify
  again, at most twice; still failing: `STATUS: BLOCKED` with the logs. Nothing is excused, skipped or loosened.
- **Reviewer:** if you change anything under `packages/`, run the full verify again into the same log and bring
  the line up to date. If not, do not run it.

## Done when
- The report has the lines `Parts:`, `File kinds:`, `Differences:` and `Shared lists:`, each followed by its table or list.
- Every row of the table and every difference is confirmed or corrected with `path:line`.
- Nothing but the report changed.
- `Verify: exit 0` is in the report, from a full run on the unchanged code.

## Out of scope
Code, tests, documents, proposals for a different design.
