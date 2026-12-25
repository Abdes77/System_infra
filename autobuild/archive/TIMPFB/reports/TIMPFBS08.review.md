# TIMPFBS08: review

Three faults found, all in the documents, and corrected. Nothing under `packages/` was changed, so the full verify was not run again (the brief's rule for the reviewer).

## Found and changed

1. **Medium: the example in `docs/HOWTO.md`, "Attach a file from a job", would have removed a record's other files.** It saved `{ [field]: fileIds }`. The value of an attachment field is the whole list: `claimFiles` (`packages/records/src/store/attachments.ts`) detaches every file that is left out, and `files.sweep` deletes detached files after 30 days. The example now keeps the files the record holds, takes them and the version from the same row, says why, and leaves no id twice when the job repeats. The example is not compiled or run by any test.
2. **Low: `docs/HOWTO.md` did not say what to do on the refusals of `fetchLink`**, which the brief asks for ("what to do on each refusal"). Added: which ones are final, which may pass, that an expired link is `refused`, and that `timeoutMs` is at most 15,000.
3. **Low: `docs/ARCHITECTURE.md` said `cuts.test.ts` stops "every function at every step".** It stops the five that write; `storageLeft` and `fetchLink` are not in it. Corrected.

`docs/acceptance/suites.json` has a new time and duration from my run of the self-test.

## Open fault, not repaired

`packages/server/test/kept-files/cuts.test.ts` failed once in attempt 1 and can fail again. I read the test, the failed log and `dropKept`, and agree with the likely cause in the report: `rowsOf` reads without an `order by`, and check (e) compares the rows as ordered text. I found no path by which a second `dropKept` changes these files. This is still not proved. The repair is `order by id` in `rowsOf`; this step may not change tests, so a step that may should make it.

## Checked, no change needed

- The other statements of the ARCHITECTURE and HOWTO parts, against `packages/server/src/kept-files/*.ts`, `files.sweep` and design 4.2.
- The figures of the report, BUILD_REPORT and KPI_LOG, against the logs in `.tmp/`: K1 with 2709 cases, seed 40556 with 158 allowed and 342 refused, 162 cut points, 251 tests, and the full verify (`exit 0`, 1474 files, 56033 tests).
- The new DECISIONS lines, against the reports of TIMPFBS01 to TIMPFBS07.
- Scope: only documents, reports and what the tools write changed. No frozen contract file changed. No copied file, so no row for `THIRD_PARTY.md`. The `Deleted files: none` line is right.

## Commands

- `pnpm test packages/server/test/kept-files`: exit 0, 5 files, 251 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2709 cases.
- `pnpm accept:run --only check:selftest --strict`: exit 0.
- `node tools/verify.mjs --only check`: exit 0. It and the kept-files tests ran after the main edits; only a line break in ARCHITECTURE and the removal of double ids in the HOWTO example came later.
- `node autobuild/steps/timpfb-checks.mjs docs`, `scope`, `kpi-log`, `verified TIMPFBS08`: ok, after the last edit of the documents.
- The full verify was not run by me. The builder's log is from before these document edits and newer than every file the track changed under `packages/`.
