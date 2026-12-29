# TPREP1S08 · Uploading from the browser

## Outcome

One general upload for every screen that sends a file: it makes a picture smaller and upright without its place and device, sends it with progress, tries again when the line breaks, and can be stopped. The assistant's files go through the same code.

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
