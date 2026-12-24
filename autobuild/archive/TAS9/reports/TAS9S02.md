STATUS: DONE

TAS9S02 "Pictures: header, limits, cutting": `packages/server/src/assistant/files/pictures.ts` (`cutPicture`, `PictureCode`, `CutPicture`, `MAX_PICTURE_SIDE`, `MAX_PICTURE_BYTES`), with tests in `packages/server/test/assistant-files/` (`pictures.test.ts`, `hostile.ts`, `fixtures/`).

Verify: exit 0 in 1940 s
Rule 14: installed first: `file-type` (MIT) judges kinds but cuts nothing; `image-dimensions` 2.6.0 (MIT, used by `procedures/builder.ts` for icon sizes) reads sizes only, no orientation, no segment checks; `buffer-image-size` is only in the lock file through another package. On npm: `image-size` 2.4.0 (MIT) and `exif-reader` 2.0.3 (MIT) read and do not cut. Nothing added or copied: the walk that cuts passes size and orientation anyway.

## Done when

- `pnpm test packages/server/test/assistant-files`: `Tests  26 passed (26)`. Covered: 432 hostile pictures (each a code or a copy that cuts to itself, none throws, each under 2 s); the whole set in a child process (`KTAS9C picture memory 52.7 MB over 432 pictures`; 85.7 MB inside the full verify; limit 128 MB); 40 photos with marked texts, 0 copies hold a marker and each copy is byte for byte the clean original; cutting a copy again gives the same bytes; `KTAS9C picture p95 1.77 ms` (7.20 ms inside the full verify).
- No error, message or log line holds a byte or name of a file: the module logs nothing and throws nothing to the caller; a failure is `{ ok: false, code }` only (test "says a code and nothing else").
- Commands: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0; full `pnpm verify` (`.tmp/tas9/verify-TAS9S02.log`): `VERIFY-END exit 0 in 1940 s`, 1577 test files passed, 26 skipped. No file under `packages/` changed after it.

Deviations:
- Stricter than the brief (one line in `docs/DECISIONS.md`): table segments must be filled exactly; ICC parts once per number; PNG kept chunks once each with sound lengths; stray bytes between JPEG segments are `damaged`.
- The "1.5 MB photo" is made in the test (the small real JPEG's header with 1.5 MB of seeded scan data), not committed as a binary. The walk does not decode, so it is the same work.
- The memory test runs `fixtures/memory.ts` in a child with `--experimental-strip-types`; `hostile.ts` therefore stays erasable TypeScript (TAS9S03 adds to it).

Skipped: none.
