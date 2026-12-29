STATUS: DONE

Verify: exit 0
1776 seconds (`.tmp/tlfc/verify-TLFCS03c.log`: last line `VERIFY-END exit 0 in 1776 s`), one run on the final files: no tracked or new file outside `autobuild/` and `docs/` is newer than the start of the run.
In it: `Test Files 1582 passed | 26 skipped`, `Tests 62429 passed | 48 skipped`; all 18 tests of `country-index.test.ts` and all 61 of `format.test.ts` ran.

## What was built

- `tools/finder/country-index.mjs`: `indexBuilder({ release, country })` with `add(place, squareName)` and `finish(packedSquares)`, `packCountry({ release, country, places })`; also `packIndex(sums)`, so that the bound of 20 million places is tested with generated sums.
- `tools/finder/test/country-index.test.ts`: 18 tests.
- `foldText` in `packages/server/src/finder/catalogue/format.ts` and its cases (see `Deviations:`).
- Four lines in `docs/DECISIONS.md`.

The files began as a draft of another agent that lay in the working tree. It was read against the brief and changed in these points:
- `add` took a latitude or longitude of `null` for 0 and put the place off Africa; it now refuses all that is not a number, as `tileOf` does since the review of TLFCS03b, and compares the rounded coordinate, as `tileOf` does.
- `foldText` removed `\p{Cf}`, a class that changes with the Unicode version of Node and also holds some signs that are seen; it now has fixed ranges, as the marks have.
- A test for packed squares that come in another order was missing (found by the faults below) and was added.

## Done when

`pnpm test tools/finder packages/server/test/finder`: exit 0, `Test Files 7 passed (7)`, `Tests 179 passed (179)`. The slowest case of this step took about 1 s; all 18 took 2.8 s in the full verify.

1. **Sums by hand on 30 places.** The six cases of "30 places added up by hand": country, regions, postal prefixes, cities (counts, middle, box, codes, squares), the order of the members, the index last, the gzip header.
   Beside it, 12,000 invented places are compared with a plain loop over the unpacked squares (seed 390303).
2. **Parts.** 15,000 invented city names in two regions each give two or more city parts, each at most 4 MiB, ranges in order and apart, 30,000 entries once each. 1,900 regions and 1,900 postal prefixes with 400 categories each give two parts of each list.
3. **The index.** Category names of 10,600 characters make `finish` throw (`bytes unpacked, over 4194304`); with 10,480 it is written, at more than 99 % of the limit.
   20 million places in 12,000 squares, 400 categories, 40 city, 4 region and 4 postal parts stay under 2 MiB (29 ms).
4. **Shuffled order.** The same 12,000 places shuffled give the same keys, hashes and bytes; also when the packed squares come in another order.
   Beside the tests, a scratch program packed 12,000 other places forwards and backwards, and again in a process with `LC_ALL=tr_TR.UTF-8 TZ=Asia/Tokyo`: one hash over all files, four times.
5. **Phases and verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify: exit 0 (above).

Nine faults were put into `country-index.mjs` one at a time: spelling by first seen, categories unsorted, squares unsorted, cities by locale, a category counted twice, the lower of two middles, a prefix of 2, `null` as 0, one name over two files.
Eight made a test red at once. "Squares unsorted" did not, because `packCountry` hands them over in order; with the added test it does. The file was then restored and compared, before the full verify.

Memory, by a scratch program that is not in the tree: 20 million invented places, 150,000 cities, 330 categories, 12,000 squares, `--max-old-space-size=2048`: finished in 245 s with the making of the places included,
heap 0.91 GB and coordinates 0.24 GB after the last `add`, at most 1.70 GB resident, 32 files, index 1.56 MB unpacked.

## Limits of the proof

- Memory grows with cities times categories, not only with places; more than 150,000 cities were not tried, nor the real release (TLFCS10).
- `pnpm typecheck` does not read `tools/finder`. A single run of `tsc` over the test file named only missing Node types, because the scratch configuration did not load them.
- Same bytes were shown on one machine with Node 22.24.0; another zlib may pack the same text into other bytes.
- A city on both sides of longitude 180 would get a wrong middle and box. Not handled.

## For the steps that use it

- TLFCS10, TLFCS12: `add` takes the name of the square as `squareOf` gives it, without `-1`, `-2`; `finish` takes the `squareEntry` of every packed file, in any order, and throws when places added and places packed differ.
- TLFCS08: when a square was cut into parts, an entry names all its parts, so a reader may open one part too many, never one too few. A postal prefix may end in a space (`e1 ` of `E1 6AN`).
- All entries of one city name are in one part. If one name alone passes 4 MiB, `finish` throws; the nearest case is places without a city spread over very many region names.

## Existing code (rule 14)

Reused: `pack`, `fitting`, `roundCoordinate`, `tileOf`, `cutSquares`, `squareOf`, `packSquare`, `squareEntry` of `squares.mjs`; keys, folds and `compareText` of `format.ts`. No search outside: the index is the catalogue's own format.

Deviations:
- `packages/server/src/finder/catalogue/format.ts` and its test are outside "Owns". The orchestrator asked for the change, because the review of TLFCS03a wanted the folding of names settled before the first index is written:
  `œ` is `oe`, `đ` and `ð` are `d`, `ł` is `l`, the okina and the apostrophes beside it count as punctuation, characters that are not seen are removed. This replaces a part of a TLFCS03a decision; the new line in `docs/DECISIONS.md` says so.
- The brief says the draft is gone and everything is written from the brief. There was one in the working tree, and the orchestrator said to complete it; what was changed stands above. Its test results were not relied on.
- `packIndex` is exported beside the two functions of the contract, for the test of 20 million places.

Skipped: none.
