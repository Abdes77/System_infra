# TWS18S03b · 500 hostile pictures

## Outcome

`pnpm test packages/server/test/images` measures the KPI "Hostile pictures": 500 damaged, huge and disguised files give 0 exceptions, and none takes over 10 s or adds over 512 MB. A defect they find in `safePicture` is repaired here.

## Read

- packages/server/src/images/** and packages/server/test/images/** (with the helpers that make pictures); autobuild/reports/TWS18S03.md; autobuild/steps/TWS18-verify.md

## Owns

- packages/server/test/images/** and, to repair what the files find, packages/server/src/images/** (each repair with a case in `safe.test.ts`; limits and error codes stay); vitest.config.ts: `ALONE_FILES` entries only

## Interfaces

`hostileFiles(seed): { name; family; bytes; expect: 'error' | 'any' }[]` in `hostile-files.ts`: exactly 500, the same for the same seed, made in memory. `error` where any result would be wrong; `any` where a decoder may honestly read what is left.

| Family | Files | What they are |
| --- | --- | --- |
| cut | 60 | JPEG (baseline, progressive), PNG, WebP (lossy, lossless) cut at 12 places each, the header among them |
| flipped | 180 | 1 to 64 random bytes changed: 60 anywhere, 60 in headers and tables, 60 in the compressed data |
| lying | 60 | sides larger or smaller than the data, 0, 65,535, 2^31 - 1; two `SOF` markers; a `VP8X` canvas unlike its picture; two `IHDR`; wrong checksums; chunk lengths beyond the end |
| huge | 40 | small files that promise much: 39.9 and 40.1 million pixels in every kind; one colour, 16 bits, interlaced; sides of 16,383 and 16,384; progressive 4:4:4 of 40 million pixels |
| slow | 30 | progressive JPEG with hundreds of scans; PNG with 100,000 empty `IDAT` chunks; PNG text and colour profiles that unpack to 100 MB; the slowest lossless WebP |
| disguised | 80 | SVG, HTML, script, PDF, ZIP, GIF, AVIF, BMP, TIFF, ICO, text, alone and behind the first bytes of JPEG, PNG or WebP; pictures with HTML or a ZIP hung on; animated WebP and PNG |
| metadata | 40 | EXIF with orientation 0, 9 and 65,535, loops, offsets beyond the end, 60 kB; broken colour profiles and XMP |
| edges | 10 | 0 and 1 byte, 10,485,760 and 10,485,761 bytes, only the magic bytes |

Small files (about 64 by 48) go through a maker with four at once, `huge` and `slow` alone in a child process that reports its peak memory.

## Done when

- `node autobuild/steps/tws18-checks.mjs tests packages/server/test/images hostile.test.ts safe.test.ts memory.test.ts limits.test.ts` passes. `hostile.test.ts` asserts the numbers of the table; for every file an answer (no exception, dead process or unhandled rejection), under 10 s, at most 512 MB added; `error` where expected; nothing of an attachment or of
  metadata in a file that comes out; an ordinary picture works after them all.
- The test prints, and the report has, the line `Hostile pictures: 500 files, 0 exceptions, slowest <ms> ms, most memory added <MB> MB`.
- The folder's tests take under 75 s alone; the slowest case is measured with `tools/test/under-load.mjs --runs 5` as in S03, with an `ALONE_FILES` entry where that shows the need. No `*.slow.test.ts`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.

## For the reviewer, as an attacker

Are the files as hostile as the table says (open ten at random)? Then the four questions of autobuild/steps/TWS18S03.md, "For the reviewer", once more on the repaired code, with files of your own.

## Out of scope

New limits, codes or kinds of pictures; the hosted build.
