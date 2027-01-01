# TPREP1S08 · Uploading from the browser

## Outcome

One general upload for every screen that sends a file: it makes a picture smaller and upright without its place and device, sends it with progress, tries again when the line breaks, and can be stopped. The assistant's files go through the same code.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on the drafts of the steps before it: `git apply --3way --exclude='autobuild/*' autobuild/failed/TPREP1S08-ahead.patch`. It is a draft, not a finished step. Where an earlier step was changed since, the code in the tree wins. Read the draft against this brief, repair it, run everything the brief and the notes name, and judge its decisions: those you keep become `Decision:` lines.

Its notes, as written then ("System_infra", "scratchpad" and "uncommitted" there mean the second work copy):

> TPREP1S08 is written in /home/user/tprep1-next, uncommitted. **Nothing was tested.** Only `biome check --write` on the changed files (fixed 1) and `tsc --noEmit -p packages/runtime` (clean) ran; e2e/ is in no type check.
> Files under packages/runtime/: new `src/files/picture.ts`, `src/files/upload.ts`, `test/files/picture.test.ts`, `test/files/upload.test.ts`; changed `src/assistant/files.ts`, `src/index.ts` (`loadUploads`). Also new `e2e/upload.spec.ts`.
> Builder must run: `pnpm test packages/runtime/test/files packages/runtime/test/assistant`.
> Then `pnpm test:e2e` for `e2e/upload.spec.ts` (at most 10 s, unmeasured) and `e2e/assistant-files.spec.ts` (its bundle now pulls in the shared files).
> Then verify `--only typecheck`, `--only lint`, `--only check`, the full TPREP1 verify, and the count baseline.
> Also `pnpm bundle:report` before (at 9f1ad92ad6) and after: the first load may grow at most 0.1 kB. The lazy chunk imports `data/errors.ts` from the first load. No report was written.
> Decision: the assistant uses the shared redraw, SHA-256 and PUT, not `uploadFile`: its frozen test expects one `fetch` try and the raw errors.
> Decision: `putBytes` uses XHR when progress is asked for (always in `uploadFile`), else `fetch`.
> Decision: pauses of 1 s and 3 s before the two repeats; `now` and `wait` can be passed in for tests.
> Decision: if a `uploadComplete` answer is lost and the repeat says NOT_FOUND, `files.pending` settles it, so `UploadClient` needs `pending` too.
> Decision: `FileNotPreparedError` moved to `picture.ts` (still exported by the assistant module); `smallerPicture` returns a JPEG `File`.
> Decision: an API refusal is kept as `UploadError.cause` (never the link); the e2e spec was needed because Node has no canvas.
> Brief against code: `newId?` in `uploadFile` has no use (`uploadStart` takes no id from the client), so I left it out. List this under `Deviations:`.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` Q50.112
- `packages/runtime/src/assistant/files.ts` whole: **the specification's "no screen uploads a file today" is out of date**, this file already draws a picture anew, hashes it and sends it. `packages/runtime/test/assistant/files.test.ts`; `packages/runtime/src/index.ts:28`; `packages/server/src/procedures/files.ts` (`uploadStart`, `uploadComplete`, 50 unfinished per person)

## Owns

- `packages/runtime/src/files/{upload.ts,picture.ts}` (new) and a late loader in `packages/runtime/src/index.ts`; `packages/runtime/src/assistant/files.ts`, which keeps its interface and calls the shared parts
- tests: `packages/runtime/test/files/{upload.test.ts,picture.test.ts}`; `e2e/upload.spec.ts` only if the bytes cannot be looked at any other way (at most 10 s, one test)

## Do not change

- `packages/runtime/test/assistant/files.test.ts` and `e2e/assistant-files.spec.ts` pass as they are; the assistant keeps its own quality (0.85) and its rules for text files. The server.

## Interfaces

- `smallerPicture(file, { maxSide = 2048, quality = 0.82 })`: canvas, white ground, upright (`imageOrientation: 'from-image'`), JPEG; a picture the browser cannot read is refused with `picture_not_openable`, **and the original is never sent**.
- `uploadFile(client, file, { onProgress, signal, newId? }): Promise<{ fileId }>`: start, one PUT, complete. Progress needs `XMLHttpRequest` (`fetch` tells none of an upload). Two repeats after a broken line or a 5xx, each with a **new** start when the link is over its 10 minutes; a refusal of the server (4xx) is not repeated. `signal` stops the PUT at once. Errors are codes (`file_size`, `upload_refused`, `no_connection`, `stopped`), never the link, which is a key.
- `PICTURE_ACCEPT = 'image/jpeg,image/png,image/webp'`.
- Every call goes through the client it is given, so a screen hands in the one of `ownWork()` or `askFor`: after somebody else signed in nothing goes out in their name.
- The whole folder loads late: the first load of the app grows by at most 0.1 kB. This step measures both, before and after, with their commits (common page).

## Done when

- `pnpm test packages/runtime/test/files packages/runtime/test/assistant` passes
- broken off in the PUT, then through at the second try; broken three times; stopped in the middle; a refusal is not repeated; progress only goes up and ends at 1
- a picture with a turn mark comes out upright and with no place, device or thumbnail in its bytes (a fixture with EXIF, its bytes searched)
- an unreadable picture: a code, and no request left the browser
- the assistant's own tests are unchanged and green
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0` and the two readings of the first load

## Out of scope

- Uploads that go on later (TPREP6), documents of a step (TPREP2), the picker's look (S12b).

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- The draft applies cleanly on the merged tree, although main changed `packages/runtime/src/index.ts` (line 74, `recordPageOf`). `loadAssistantFiles` still stands at line 28.
- Draft note "`pnpm bundle:report` before (at 9f1ad92ad6)": wrong commit now. "Before" is measured at the commit S08 starts from. Main gives 342.12 kB of 350 (`docs/DECISIONS.md`, "TUI16 merge of main 44b7b2e62"; limit main:tools/bundle/report.mjs:18).
- If `e2e/upload.spec.ts` stays, it **renames a test**: `tools/test/e2e-shards.test.ts` builds the title `refuses "1/<spec files + 1> undefined"` from the number of spec files (main: `const tooMany`; 101 files, so 1/102 becomes 1/103). `count.mjs --compare` then reports one lost test: give it with `--moves` and say so. `tools/test/e2e-shards.test.ts` itself stays green.
- The spec needs no registration (main:docs/HOWTO.md, "The browser suite on GitHub"). `minPassed` of `test:e2e` in `tools/accept/suites.json` is 269 now (was 266); raise it only with a whole run (`node tools/accept/run.mjs --floor --raise`).
- `packages/ui/src/components/code-reader/picture.ts` (TIP10) reads codes out of a picture; it exports no redraw, so it does not replace `smallerPicture`.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- The draft still applies cleanly on this tree (`git apply --check`, exit 0).
- "Main gives 342.12 kB" is out of date: last readings 341.96 and 342.57 kB. Measure "before" at the commit the step starts from.
- Spec files: still 101 without `pwa`, `perf`, `second-factor` and, new, `portal` (`tools/test/e2e-shards.test.ts`). So `1/102` becomes `1/103` with `e2e/upload.spec.ts`, as the brief says; the baseline has `1/102` now (`tools/test/count-baseline.json:709368`).
- `packages/runtime/src/data/files.ts` is new in main: the files of a record, reading only (`useRecordFiles`). It uploads nothing and replaces nothing of this step. `pnpm test packages/runtime/test/files` also runs its test `packages/runtime/test/files.test.tsx`.
