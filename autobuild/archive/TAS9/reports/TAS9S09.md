STATUS: DONE

# TAS9S09 Documents

Only added lines in the six documents. No code or test changed.

## Done when

1. `node tools/verify.mjs --only check`: `check ok: ... findings ... selftest`, `verify: ok in 113.8 s`, exit 0.
   `pnpm test packages/api-contract/test/contract.test.ts`: `Test Files 1 passed (1)`, `Tests 18 passed (18)`.
2. `node tools/checks/findings.mjs --schema`: `findings ok: ... docs/THREAT_MODEL.md agree`. `--report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`. Both exit 0.
   Limit: `--schema` reads only the first boundary table of the threat model, so it does not check the new table. Its proofs were checked with `ls`: `packages/server/test/assistant-files/{procedures,for-model,attacks,pictures,readers}.test.ts` all exist.
3. Sections and lines: ARCHITECTURE "Files given to the assistant (track TAS9)"; HOWTO "Let the assistant read a new kind of file"; THREAT_MODEL "Files given to the assistant (track TAS9)"; BUILD_REPORT "Final build, track TAS9"; UI_DEFERRED one row; DECISIONS 11 lines plus 11 deviation lines.
   `git diff --numstat`: 0 lines removed in all six. (`autobuild/state.json` was already modified when the step started; not touched.)
4. Checked against the code:
   - Functions: `addFile`, `fileStatus`, `ownFile`, `removeFile`, `mayUseFiles` (`assistant/files/store.ts`); `fileForModel`, `attachmentForModel` (`for-model.ts`); `fileForDownload` (`@erp/records`); `registerFileReader`, `readContent`, `canRead`, `kindOf`, `FileCode`, `READ_TIMEOUT_MS` (`readers.ts`); `limitContent` and its limits (`limits.ts`); `readStored` (`stored.ts`); `cutPicture`, `MAX_PICTURE_SIDE`, `MAX_PICTURE_BYTES` (`pictures.ts`); `neutral` (`knowledge/model.ts`); `loadAssistantFiles`, `prepareFile`, `sendFile` (`@erp/runtime`); `sweepFiles` (`jobs/file-jobs.ts`); the job (`jobs/assistant-files-sweep.ts`); the read-only rule (`middleware/stage.ts`); `hostilePictures`, `hostileDocuments`.
   - Paths: `packages/server/src/assistant/files`, `packages/server/src/files/detect.ts`, `packages/server/test/assistant-files/hostile.ts`, `packages/db/migrations/tenant/4630_assistant_files.sql`, `packages/api-contract/src/contract/assistant-files.ts`, `autobuild/UI_DEFERRED.md`.
   - Commands: `pnpm test packages/server/test/assistant-files` and `pnpm verify` (named in HOWTO; not run in this step, no code changed).
   - `@erp/intake-files` is in neither the tree nor `origin/main`; TVSP2 is `running` in `autobuild/tracks.json`; the verify limit in `tools/accept/suites.json` is still 1000 s.

All eleven decision lines of the brief hold in the code; none was left out.

Rule 14: no search, documents only. Rule 16: no screen built; the row is in `autobuild/UI_DEFERRED.md`.

Deviations:
- UI_DEFERRED: the one row stands under its own small heading and table header, not appended to the TKNW table.
- THREAT_MODEL: "a file made to do harm" is two rows (picture; text and table), so that each proof is one test file.
- DECISIONS: a deviation already recorded by its own step's `TAS9S0x` line was not written twice; the added lines are the deviations of the reports that had none. S05's test notes are one line.
- DECISIONS 3 also holds for `remove` (a read-only workspace gets none of the three); ARCHITECTURE says so.

Skipped: none.
