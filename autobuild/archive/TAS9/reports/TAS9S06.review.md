# Review of TAS9S06, the browser side

One problem found and repaired.

1. **Low, repaired.** A text file whose name is only its extension (`.csv`, ` .md`, or a reordering mark before `.log`) was sent under that name. The server's `cleanFileName` drops the leading dot, so nothing is left of the extension and `files.uploadStart` refuses the file as `file_type`. Pictures already had a rule for this (`picture.jpg`). `packages/runtime/src/assistant/files.ts` now applies the same rule to text (`text.csv`), so a text name whose stem has no letter, digit or symbol (`---.csv`) also becomes `text.csv`. Three cases added to `packages/runtime/test/assistant/files.test.ts`, one line in `docs/DECISIONS.md`.

Checked, as the brief asks

- **Orientation:** the browser test fails when the turn mark is ignored. I set the mark to 1 before the picture was opened: the result was 2048 x 683 with the quarters in the wrong places, and the test failed at `expect(result.picture)`. The builder's report is right that replacing the option by `none` is not noticed in the browser test; the unit test holds the option.
- **First load:** a static export of the module added to `packages/runtime/src/index.ts` makes the browser test fail at `expect([...firstLoad].filter(holds)).toEqual([])`. Both changes were undone.
- **Names and types:** pictures and text were compared with the server's own `cleanFileName` and `nameFitsType`. Pictures always fit; text fits when the extension is one of the five the brief lists and is the last thing in the name.
- **Release:** the bitmap is closed and the canvas set to 0 x 0 in `finally`, also when drawing or saving fails.
- **Encodings:** Windows-1252 and marked UTF-16 come out as text that the server's `detectType` accepts; UTF-16 without a mark is refused by the server, as the brief decides.
- **Upload:** method, URL and headers are used as answered; the error of a refused upload has no link in it.
- **Rule 15:** no second implementation that could be shared. `browserImageTools` in the theme editor draws square PNG icons; `decodeText` in `packages/server/src/assistant/files/text.ts` reads the same encodings but is server code and runs only after the upload check that made this one necessary.
- **Frozen files:** none changed.

Noted for TAS7, not changed because the brief says every other kind passes unchanged: a file the browser gives no type (possible for `.docx` or `.pdf` on some machines) is sent with an empty `contentType`, which the input of `files.uploadStart` refuses (at least 1 character), and a `.zip` announced as `application/x-zip-compressed` is no attachment type of the server. The form needs a text for these refusals.

Commands on the final code

- `pnpm test packages/runtime packages/i18n`: 51 files, 936 tests passed.
- `pnpm test:e2e e2e/assistant-files.spec.ts`: 1 passed, the test took 566 ms; no server is left on ports 3000, 3001, 3100 and 3101.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- The full `pnpm verify` was not run, as the brief says; TAS9S08 runs it on the final code.
