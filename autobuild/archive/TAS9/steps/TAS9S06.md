# TAS9S06 · The browser side

## Outcome

Code without a look (builder rule 16: no screen, no component) that makes a file ready and sends it. TAS7 builds the form on it later.
`packages/runtime/src/assistant/files.ts`:

```ts
export interface PreparedFile { blob: Blob; name: string; contentType: string; sha256: string }
export class FileNotPreparedError extends Error { readonly code: 'picture_not_openable' | 'file_size' }
export function prepareFile(file: File): Promise<PreparedFile>;
export function sendFile(client: AssistantFilesClient, file: File): Promise<{ fileId: string; state: string; kind: string; code?: string }>;
```

- **Pictures** (type `image/*`, or an extension of jpg, jpeg, png, gif, webp, heic, heif when the browser gives no type): opened with
  `createImageBitmap(file, { imageOrientation: 'from-image' })`, drawn on a white canvas upright, at most 2,048 long (never made larger), as JPEG at 0.85; the
  name ends in `.jpg`. So the turn mark, place, device and thumbnail are gone and iPhone photos (HEIC) are converted where the browser can open them.
  Cannot be opened or drawn: `picture_not_openable`.
- **Text**: a browser may give `.csv` as `application/vnd.ms-excel` or nothing, which `files.uploadStart` refuses: by extension `csv` is `text/csv`, and `txt`, `text`,
  `log`, `md` are `text/plain`. `files.uploadComplete` accepts text only when its first 4,096 bytes are UTF-8 (`packages/server/src/files/detect.ts`), so
  a Windows-1252 or UTF-16 file, as Swedish Excel writes, never gets in. Therefore text that is not valid UTF-8 is written again as UTF-8 here: UTF-16 by its byte
  order mark, else Windows-1252 when it holds no NUL. The spec says "other kinds pass unchanged"; this exception is decided in the plan, and the upload
  check stays as it is. Valid UTF-8 passes byte for byte.
- **Every other kind** passes unchanged.
- **Size first.** An empty file, and any file but a picture over 25 MB, is refused as `file_size` (the server's own code) from `file.size`, before a byte is read: hashing needs the whole file in
  memory. Checked again on the result, because text written as UTF-8 can grow.
- `sha256` is hex, by `crypto.subtle`.
- **`sendFile`**: `prepareFile`, `files.uploadStart`, the upload with exactly the returned method, URL and headers, `files.uploadComplete`, `assistantFiles.add`.
  A step that fails stops the rest and throws its own error; an upload answered with an error status throws without the URL in the message.
  `AssistantFilesClient` is the small structural type of the four procedures used, taken from the contract's types.
- **Loaded only when used**: `packages/runtime/src/index.ts` exports only `loadAssistantFiles = () => import('./assistant/files.ts')` and types.
- **Text**: `assistantFiles.error.picture_not_openable` in `packages/i18n/locales/en.json`: "This picture cannot be opened here. Send it as JPEG.", and
  `assistantFiles.error.file_size`: "This file is empty or larger than 25 MB." An own top-level name, because TAS3, TAS8 and TAS10 may add `assistant`; add it to `NAMESPACES` in
  `packages/i18n/src/init.ts`, else it is never loaded, and test both texts through `initI18n`. Then `pnpm i18n:test-language` writes `ar-XB.json`.

**Tests.** `packages/runtime/test/assistant/files.test.ts` with a fake canvas and client: sizes, never larger, name and type, each text encoding, the order of calls, each
failure, and that `arrayBuffer` is never called on a file of the wrong size. One browser test, `e2e/assistant-files.spec.ts`, one `test`, no sign-in: bundle the module with `esbuild` (installed), open a page of a secure
origin (`localhost`; `page.route` may answer an empty page), and give `prepareFile` a photo with orientation 6, a place, a maker and a thumbnail (made in the test):
the result is upright by its pixels, at most 2,048 long, and holds none of the markers. The same `test` also bundles `packages/runtime/src/index.ts` with `esbuild` (`packages: 'external'`,
splitting, `write: false`, metafile) and demands that `assistant/files.ts` is neither in the entry chunk nor reached from it by a static import. The browser suite is close to its limit (2,116 of 2,400 s), so the test
must take under 5 s; the report gives its time. The limits, `minPassed` and configurations are not touched here.

## Read

- `packages/runtime/src/device/boot.ts` lines 28 to 60 (loading on demand); `packages/runtime/src/index.ts`
- `packages/api-contract/src/contract/files.ts`, `assistant-files.ts`; `packages/server/src/files/detect.ts` lines 28 to 80
- `e2e/README.md` lines 1 to 25; `playwright.config.ts`; `docs/HOWTO.md` "Skip or exclude a browser test"
- `packages/i18n/src/init.ts` lines 1 to 30

Rule 14: one short look for an installed package or an npm one that resizes and turns pictures in a browser; licences MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense,
PostgreSQL only; copied files in `THIRD_PARTY.md`. A few lines on the browser's own functions are expected; write `Rule 14:` in the report.

## Owns

- `packages/runtime/src/assistant/files.ts`, `packages/runtime/test/assistant/files.test.ts`, `e2e/assistant-files.spec.ts`; one export in `packages/runtime/src/index.ts`;
  the new texts in `packages/i18n/locales/en.json` and `ar-XB.json`, one line in `packages/i18n/src/init.ts` and their case in `packages/i18n/test/i18n.test.ts`

## Do not change

- `packages/server/**`, `packages/api-contract/**`, `packages/blocks/**`, `packages/ui/**`, `apps/**`, `playwright*.ts`, `tools/accept/**`, other files of `e2e/`.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Consumes the procedures `files.*` and `assistantFiles.add`. Provides `loadAssistantFiles` to TAS7.

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests. Then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs them again). Last, when
every file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile
(20 to 25 minutes on this container):

```sh
mkdir -p .tmp/tas9; cat > .tmp/tas9/verify.sh <<'SH'
L=.tmp/tas9/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/verify.sh TAS9S06 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S06.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S06.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`, `Rule 14: …`, `Browser test: <n> s`.

## Done when

- `pnpm test packages/runtime packages/i18n` passes
- `pnpm test:e2e e2e/assistant-files.spec.ts` passes; no server is left running
- the commands above pass and the report has its `Verify: exit 0`, `Rule 14:` and `Browser test:` (seconds) lines
- the report has the line for `autobuild/UI_DEFERRED.md`: drop or take a photo, choose a file, see "checking", remove; `files.*`, `assistantFiles.*`

## For the reviewer

You did not see the work. Check that the browser test fails when the orientation is ignored, that the module is not in the first load, that names always
fit their type for `files.uploadStart`, and that bitmap and canvas are released.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- Buttons, drop areas, waiting for the scan with `assistantFiles.get` (TAS7).
