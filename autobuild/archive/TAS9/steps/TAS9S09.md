# TAS9S09 · Documents

## Outcome

The documents say what the code does (read the code, not the design, where they differ). Added sections and lines only; what others wrote stays.

- **`docs/ARCHITECTURE.md`**, new section "Files given to the assistant (track TAS9)": the way of a file from upload to `FileForModel`; the table 4630 and why its rows last a day; the three
  procedures, the job, the feature key; the two functions and that `attachmentForModel` uses the gate of `files.download`; pictures are never decoded; the browser side.
  The row of `assistantFiles` in section 10 stands since TAS9S04: leave it. `packages/api-contract/test/contract.test.ts` reads that table.
- **`docs/HOWTO.md`**, new section "Let the assistant read a new kind of file": write a `FileReader`, its codes and notices, 8 seconds, register it, hostile files in
  `packages/server/test/assistant-files/hostile.ts`, allow the kind for upload in `files/detect.ts` if it is new.
- **`docs/THREAT_MODEL.md`**, new section with the table header `| Boundary | Threat | Control | Proof |`: another person's file; attachments through the assistant; orders inside a file or its
  name; hidden data; a file made to do harm; file text in logs. Each proof is the path of one existing test file.
- **`docs/BUILD_REPORT.md`**, "Final build, track TAS9": steps, readings of TAS9S08, what people notice (nothing, the key is off), and
  `Deploy: tenant migration 4630; no variable, no start-up check`.
- **`autobuild/UI_DEFERRED.md`**, one row: drop or take a photo, choose a file, see "checking", remove (TAS7 builds the plain form); `files.*`, `assistantFiles.*`.
- **`docs/DECISIONS.md`**, one line each at the end, starting `- TAS9:`:
  1. `assistant_files` has the column `notices` and keeps lines as `[page, text]`: `get` answers notices, and short lines would be megabytes as objects.
  2. The job is `assistant.files.sweep`: job names are lower case.
  3. `get` has effect `change`: it may store the reading; a read-only workspace gets neither `add` nor `get`.
  4. JPEG: `APP0` without thumbnail, `APP2` only for colour profiles, `APP14` Adobe kept: thumbnails would stay and colours go wrong otherwise.
  5. A long text is cut at 200,000 characters with a notice, not refused; lines over 2,000 characters are divided.
  6. The upload check takes only UTF-8 text; the browser side writes other encodings again as UTF-8, the check stays.
  7. The code list gained the picture codes, `too_slow`, `file_not_ready`, `file_blocked`.
  8. CSV is read with `csv-parse` because `@erp/intake-files` is not in `main`; TAS12 or TIMPR joins them.
  9. The full verify ran outside `accept:run` (limit unchanged, TVSP2 open).
  10. Phone photos already attached to a record are mostly refused (`picture_too_large`, `picture_turned`), because only the browser side shrinks and turns; the user opens and sends the photo again.
  11. The clean-up keeps the row and hash of a held file until it is a day old, without its lines: TAS2 recognises the same paper by it.
  Leave a line out when the code does not hold it, name it in the report with the reason, and add one for each deviation the reports `autobuild/reports/TAS9S*.md` name.

Plain words, short sentences, no names of files a reader does not need.

## Read

- `packages/server/src/assistant/files/*.ts`; `packages/api-contract/src/contract/assistant-files.ts`; `packages/runtime/src/assistant/files.ts`
- the "Deviations" of `autobuild/reports/TAS9S01.md` to `TAS9S08.md`
- the last section of `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` and `docs/THREAT_MODEL.md` for the form (not whole files); the last table of `autobuild/UI_DEFERRED.md`

## Owns

- the six documents above, added lines only

## Do not change

- All code and tests; `docs/design/**`, `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/plan/**`, `CLAUDE.md`, `docs/contracts/**`.

## Done when

- `node tools/verify.mjs --only check` and `pnpm test packages/api-contract/test/contract.test.ts` exit 0
- `node tools/checks/findings.mjs --schema` and `--report` exit 0 (the proofs exist)
- the sections and lines above exist, and no line another track wrote changed
- the report names each function, path and command it checked against the code

## For the reviewer

You did not see the work. Take five statements of the new sections and check each in the code. Every name, path and command must exist. Run
`node tools/verify.mjs --only check` after a change, not the full `pnpm verify`: no code changes here.

## Out of scope

- Repairs of code; the pull request.
