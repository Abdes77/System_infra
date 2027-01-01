STATUS: DONE

TAS9S06, the browser side: `packages/runtime/src/assistant/files.ts` (`prepareFile`, `sendFile`, `FileNotPreparedError`), `loadAssistantFiles` in `packages/runtime/src/index.ts`, and the texts `assistantFiles.error.*`.

Done when

1. `pnpm test packages/runtime packages/i18n`: `Test Files 51 passed (51)`, `Tests 933 passed (933)`.
2. `pnpm test:e2e e2e/assistant-files.spec.ts`: `1 passed`; the test took 456 ms in the last run and 970 ms in the first (under 5 s). Playwright stops its own servers; ports 3000, 3001, 3100 and 3101 answered nothing afterwards.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. One full `pnpm verify` on the final code: `Test Files 1584 passed | 26 skipped (1610)`, `Tests 62440 passed | 48 skipped (62488)`, `VERIFY-END exit 0`.

Verify: exit 0 in 1660 s
Rule 14: no installed package resizes or turns pictures; on npm `pica` 10.0.3 (MIT, resizes only) and `browser-image-compression` 2.0.2 (MIT, last changed 2023) were looked at; neither is used, the browser's `createImageBitmap`, canvas, `TextDecoder` and `crypto.subtle` do it in a few lines; no file copied.
Browser test: 1 s
UI_DEFERRED: TAS9, TAS9S06, the assistant's file control (TAS7): drop or take a photo, choose a file, see "checking" while the scan runs, remove a file, show `assistantFiles.error.picture_not_openable` or `file_size`; calls `loadAssistantFiles().sendFile` (`files.uploadStart`, `files.uploadComplete`, `assistantFiles.add`), `assistantFiles.get`, `assistantFiles.remove`.

Rule 15: the only picture drawing in the repository is `browserImageTools` in `packages/builder/src/theme-editor/ThemeEditor.tsx` (square PNG icons, another package and purpose); there was no browser upload code for `files.*`, so nothing is duplicated.

Checks of the browser test (each mutation was undone afterwards)
- With a static `export { sendFile } from './assistant/files.ts'` added to the runtime's index, the test fails at `expect([...firstLoad].filter(holds)).toEqual([])`.
- With `imageOrientation: 'none'` the test still passes: this Chromium applies the Exif turn mark whatever the option says, so no browser test can tell the two options apart here. The test does check the turned result by size (683 x 2048) and by the colour of each quarter; the unit test checks that `from-image` is passed.

Deviations:
- The 25 MB limit is a constant in `files.ts`: the server's `MAX_ATTACHMENT_BYTES` cannot be imported by browser code (line in `docs/DECISIONS.md`).
- A picture name with nothing to keep becomes `picture.jpg`, and a long stem is cut at 200 characters (line in `docs/DECISIONS.md`).
- `packages/i18n/test/i18n.test.ts`: `assistantFiles` was added to the list of expected namespaces, besides the new case.
- Noted, not changed: `knowledge` is a top-level name in `en.json` but is not in `NAMESPACES` in `packages/i18n/src/init.ts`; it belongs to another track.

Skipped: none. HEIC conversion cannot be tried here (Chromium does not open HEIC); the unit test covers both the converted and the refused case with a fake bitmap.
