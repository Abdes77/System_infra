STATUS: DONE

TAS9S04 "Procedures and clean-up": `assistantFiles.add`, `.get`, `.remove`, the job `assistant.files.sweep`, and `ownFile` and `mayUseFiles` in `store.ts` for TAS9S05. Attempt 2 checked the work of attempt 1 against the brief, changed no code, and measured K1 on a fresh test database.

Verify: exit 0 in 1882 s

That is attempt 1's full verify (`.tmp/tas9/verify-TAS9S04.log`, ended 07:48 UTC): `Test Files 1582 passed | 26 skipped (1608)`, `Tests 62382 passed | 48 skipped (62430)`. It was not run again: the last code file changed at 06:06, before it started.

**Read this first: the K1 margin is thin on this container.** On a fresh database, five runs of this step took 261, 263, 236, 225 and 188 s: the first two were over the 240 s limit, the last three under it. The unchanged base moved the same way. If the gate's K1 passes 240 s, suspect the container's speed first; the count of leaks was 0 in every run.

Done when:

1. `pnpm test packages/server/test/assistant-files packages/server/test/billing-stage/matrix.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract/test/contract.test.ts`: exit 0, `Test Files 10 passed (10)`, `Tests 1018 passed (1018)`. Run again in this attempt.
2. `pnpm kpi:k1 --gate`: exit 0 in 188 s (the last run; 225 and 236 s in the two before it). `K1: 0 leaks (2527 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 228 of 228; tenant jobs covered 50 of 50)`. Before this step it was 2514 cases, 225 procedures and 49 jobs. K1 prints counts, not names: the complete counts include `tenant.assistant_files`, the three procedures and the job.
3. `pnpm check:contract`: exit 0, `contract ok: 10 exports in range`, 660 procedures compared. `pnpm check:frozen`: exit 0, `frozen ok: 53 frozen files match the manifest`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run again in this attempt.

K1 time, before and after. Every run had its own fresh `erp_test` and nothing beside it. "Before" is a copy of `HEAD` without this step. In the order they ran:

| Run | Before (s) | After (s) |
|---|---|---|
| 1 | | 261 |
| 2 | | 263 |
| 3 | 257 | |
| 4 | | 236 |
| 5 | 213 | |
| 6 | | 225 |
| 7 | 185 | |
| 8 | | 188 |

- Times fell through the series for both versions, so the drift is not from this step. Its cause was not found; CPU steal read 0 to 1 % in runs 2 to 8 (not measured in run 1).
- A fresh database alone does not guarantee a time under 240 s: runs 1, 2 and 3 were over it.
- This step's own share, measured alone: `seedAssistantFiles` 1.2 to 1.7 ms per tenant, and 58 to 65 ms to load the new server modules in a test file. My estimate from that is one to three seconds of K1, including the 13 new cases. The new seeding has nothing worthwhile left to save.
- Most of K1 lies outside the test cases, mainly in loading the server anew for each of about 45 isolated files. That is in `vitest.config.ts` and the shared test world, not in this step, so I left it.

Deviations (the first three are in `docs/DECISIONS.md`):

- `get` and `remove` also answer `files_not_configured` without an object store, checked before the file is looked up.
- A file without a hash on its `file_objects` row gets one only when its bytes are read. For a kind without a reader, a blocked file or missing bytes `sha256` stays null. `files.uploadStart` always writes a hash.
- The sweep treats a row whose upload has no `file_objects` row as one whose bytes are gone. Its rules are called `expired` and `unreachable` in audit and event.
- `canRead(contentType)` was added to `readers.ts` (TAS9S03), so that no byte is read for a kind without a reader.

Rule 14: no search was needed, this is platform-specific code; no package added, no file copied. Reused: the object store adapter, `commitChange`, `previewAsked`, `normalizeContentType`, `mapped`, `readContent`.

Rule 16: no screen built. For `autobuild/UI_DEFERRED.md`: TAS9, TAS9S04, attaching a file in the assistant with its state, reason, notices and removal; calls `files.uploadStart`, `files.uploadComplete`, `assistantFiles.add`, `.get`, `.remove`.

For the track session:

- TAS1's refusal (`assistantMode()`) is not in the tree, so the three procedures do not have the stop for all. TAS1 adds it (`autobuild/specs/TAS1/SPEC.md`, Q46.34).
- `packages/server/src/assistant/rules/` is not in the tree, so TAS8 adds the rows for `assistantFiles.add`, `.get` and `.remove`, all three `never`.
- TAS9S07 and TAS9S08 have the same 240 s limit on K1 and can meet the same drift.

Skipped: none.
