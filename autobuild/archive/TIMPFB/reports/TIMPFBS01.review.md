# TIMPFBS01 review

No serious problem found. Three small gaps in the step's report were corrected; no code changed.

## Found and changed (all minor, in `autobuild/reports/TIMPFBS01.md`)
1. `File kinds:` is to list every place, but left out `packages/server/src/print/outputs.ts:583`
   (`attachFinish` filters on `attachment`), the insert at :284, and the two detach updates at
   `packages/records/src/store/attachments.ts:72` and :109, which filter on no kind. Added. The
   conclusion stands: `intake_file` needs no line, because a detach matches only a file a record claimed.
2. `tools/files/move-logos.ts:86` and :98 use `OBJECT_FILE_KINDS` on the older table `tenant.files`,
   not on `tenant.file_objects`. Said so.
3. The test pick-up pointed at a helper that walks the folders (`vitest.config.ts:515-545`); the
   include list is `nodeInclude` at :52, used at :689. Corrected.

## Checked
- The `path:line` references of the parts table and of the eight differences, read against the
  code, including the corrections (`Change` at `packages/db/src/contract.ts:827`, `usage-sweep.ts`
  not under `limits/`, `storageBytes` not exported).
- `File kinds:` against every query on `tenant.file_objects` in `packages/*/src`, `apps` and `tools`,
  and against the migrations (only 0305 names the table).
- `Shared lists:` against `tools/checks/index.json`, `.dependency-cruiser.cjs`, `egress-only.mjs` and
  the header of `quota-sites.mjs`.
- The verify line against `.tmp/verify-TIMPFBS01.log`: ends in `exit 0`, 1574 s, 1402 files and 50740
  tests passed; no file under `packages/` outside `node_modules` is newer than the log.
- The step commit changed only the report and the orchestrator's `state.json`; the line in
  `autobuild/FABLE_OWED.md` is from the orchestrator's own commit d99c509a1.

Verify was not run again, as the brief says when nothing under `packages/` changes.
No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.
