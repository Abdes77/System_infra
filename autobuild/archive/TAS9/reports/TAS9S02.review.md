One problem found and fixed.

## Found

- **Medium, fixed: memory grew far beyond the size of the picture.** `Copy` in `packages/server/src/assistant/files/pictures.ts` kept one view object per kept piece. A 6.2 MB JPEG that alternates `DRI` segments and empty comments made about 620,000 of them: 106 MB for one picture. The hostile set had long runs of kept segments and of cut ones, never the two in turn, so its memory test did not see it.
  - Test: `packages/server/test/assistant-files/hostile.ts` has two more pictures, "endless tables between comments" and "endless data chunks between texts". With them and the old code the memory script grew by 176 MB in each of three runs (limit 128 MB).
  - Repair: the pieces are now positions in a typed array, not objects. The same JPEG takes 10 MB, and the whole set grew by 57 to 71 MB in four runs of the script. What a copy holds did not change.

## Known limits, not changed

- Bytes added inside the data of a scan (after the last coded block, before the next marker), or inside `IDAT` after the end of the compressed data, stay in the copy. The brief keeps scans and `IDAT` whole and forbids decoding, so they cannot be told apart from picture data.
- A colour profile (`ICC_PROFILE`, `iCCP`) is kept as it is, with any text it holds. The brief asks for this.
- Stray bytes between two JPEG segments give `damaged`, though many viewers tolerate them. The builder recorded this in `docs/DECISIONS.md`; it errs on the safe side.

## What was checked

- **Getting a marker through**: 12 kinds of segment (Exif, another `APP1`, `MPF`, a false `ICC_PROFILE`, `JFXX`, IPTC, comment, `DNL`, reserved markers, a false `Adobe` and others), at every marker of the baseline, progressive and restart fixtures, so also between scans, with 0, 1 and 5 fill bytes: 1,794 pictures, each copy byte for byte the clean original. The lower-case PNG chunk and the split `APP2` are covered by the step's tests.
- **Pictures from a real encoder** (Pillow, not committed): 14 files, among them CMYK, RGB with `Adobe`, grey, progressive, a profile in several parts, `MPO`, palette with `tRNS`, 16 bit and animated PNG. Each copy decodes to the same pixels as the original, keeps the same profile and holds no marker.
- **Seeded damage**: 60,000 pictures, none throws; each of the 32,237 copies cuts to itself.
- **Slow or endless walks**: eleven patterns of 5 to 25 MB (25 MB is the upload limit), the slowest 0.85 s.
- **Brief**: exports, limits, codes, orientation in both byte orders, `Adobe` flags, `JFIF` without thumbnail, checksums. No message or log line in the module.
- **Duplicates (rule 15)**: none. `procedures/builder.ts` only reads icon sizes through a package. No source file was copied, so `THIRD_PARTY.md` needs no row.
- No frozen contract file changed.

## Commands after the repair

- `pnpm test packages/server/test/assistant-files`: 26 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The builder's full run is older than this repair; TAS9S08 runs it on the final code.
