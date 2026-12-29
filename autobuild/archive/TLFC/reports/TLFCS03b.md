STATUS: DONE

Verify: exit 0
1624 seconds (`.tmp/tlfc/verify-TLFCS03b.log`: last line `VERIFY-END exit 0 in 1624 s`), one run, every file final before it.
In it: `Test Files 1581 passed | 26 skipped`, `Tests 62396 passed | 48 skipped`; no test of this step is among the skipped ones.

This is attempt 2. The full verify, the three phases, the scratch program and the six faults below were run in attempt 1, on the same files. For attempt 2 it was confirmed that both files of the step are byte for byte
those that were verified, that no tracked or new file outside `autobuild/` and `docs/` is newer than the log (git-ignored build output aside), and the step's tests were run once more. So the full verify was not repeated.

## What was built

- `tools/finder/squares.mjs`: `tileOf`, `cutSquares`, `squareOf`, `packSquare`, `squareEntry`; for TLFCS03c also `pack`, `fitting`, `roundCoordinate`.
- `tools/finder/test/squares.test.ts`: 39 tests.
- Four lines in `docs/DECISIONS.md`.

Both files are a draft that was taken over, see `Deviations:`.

## Done when

`pnpm test tools/finder packages/server/test/finder`, run again in attempt 2: `Test Files 6 passed (6)`, `Tests 146 passed (146)`. In attempt 1 the slowest case of this step took 0.46 s alone, and all 39 took 3.1 s in the full verify.

1. **The same 12,000 places twice, and once shuffled: same names, bytes, hashes.** Case "gives the same names, bytes and hashes twice and in another order (seed 31)".
   Beside the tests, a scratch program packed 12,000 other places forwards and backwards in one process, and again in a second process with `LC_ALL=sv_SE.UTF-8 TZ=Asia/Tokyo`: one hash over all files, four times the same.
2. **Property cases.** Six seeds (11 to 16, in the case names) of 25,000 points: every place has one square; the tile contains it, by the inverse formula of the projection;
   no square lies in another; under zoom 14 none has more than 5,000; the tile each square was cut from has more than 5,000. Seed 21 checks on the unpacked files that every place lies in its tile, no file has more than 5,000, and all ids come back once.
   The scratch program tried 200,000 corners of zoom 14 tiles: the tiles of zoom 8 to 13 always contain that of zoom 14, and a place and its rounded coordinates have one tile.
3. **One spot, long names, poles, longitude 180.** 12,000 places on one spot give `-1`, `-2`, `-3` with 5,000, 5,000 and 2,000 in `id` order (seed 41). Long names cut a zoom 8 square by size;
   exactly 4 MiB stays whole and one byte more makes two parts. The four corners of the map give `8-0-0`, `8-0-255`, `8-255-0`, `8-255-255`.
4. **Phases and verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify: exit 0 (above).

The tests were tried on six faults put into `squares.mjs` one at a time, and each made at least one test red: ids sorted by locale, a cut at 5,000 instead of 5,001, the system byte left as it was,
longitude 180 one tile too far, a latitude not rounded, the squares not sorted. The file was then restored and compared, before the full verify.

## Limits of the proof

- Same bytes were shown on one machine with Node 22.24.0. Another zlib version may pack the same text into other bytes; the tests fix the unpacked text and the header, not a packed hash.
- `pnpm typecheck` does not read these two files: no tsconfig of the repository includes `tools/finder`. The phase passes, but says nothing about them.
- Speed and memory on a real country are not measured here (TLFCS10).

## For the steps that use it

- TLFCS04: `tileOf` throws for a latitude beyond 90 or a longitude beyond 180. Its brief drops only rows with "no finite coordinates" as `position`; it has to drop these too, or one bad row ends an import.
- TLFCS04: `otherCategories` is packed in the order given, so it needs one fixed order.
- TLFCS03c: `cutSquares` returns `{ square, z, x, y, places }`, sorted by name. A zoom 14 square may hold more than 5,000; `packSquare` makes the parts, in number order (`-2` before `-10`). The index has to be sorted by key with `compareText`.
- TLFCS03c: `fitting(entries, wrap, most?)` is a generator of `{ from, to, text }`. `pack` throws over `MAX_FILE_BYTES`, which gives the error for a too large `index.json.gz`.
- `packSquare` throws for a place of another tile, an id twice, a member that is `undefined`, no places, more than 5,000 places under zoom 14, and one place too large for a file.
- TLFCS10: DuckDB may return `count(*)` as BigInt; `cutSquares` takes plain numbers and throws otherwise.

## Existing code (rule 14)

Reused: `compareText` and the constants of `format.ts`, `node:zlib`, `node:crypto`. Searched: no map tile package is installed; on the registry `@mapbox/tilebelt` (2.0.3, MIT) looked like the fit by name; its code was not read.
Not used: the track allows no package the brief does not name, and the formula is a few lines.

Deviations:
- The brief says that no draft exists and that everything is written from the brief. There was one: `squares.mjs` and `squares.test.ts` lay in the working tree when attempt 1 began, with a note in `/home/user/tlfc-prep/S03b/.tmp/draft-note.md`,
  and the brief as it stood then said to take it over. They were not written anew: they were read against the contract, found complete, and left unchanged. The four decision lines come from the same note.
  Its statements about test results were not relied on; the results above are from this builder's own runs.

Skipped: none.
