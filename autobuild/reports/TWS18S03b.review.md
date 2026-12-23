# Review of TWS18S03b 500 hostile pictures

One incomplete repair, completed. One open question of the builder, measured again. Everything else held.

Verify: exit 0 in 1232 s

## Found and changed

**1. SHOULD, fixed: "a picture of nothing" still came out.** The repair in `header.ts` refused a JPEG only when the file stops right behind the header of its first scan. With a marker there instead, the decoder made the same grey picture (every pixel 128, 128, 128). Tried on baseline and progressive files: the end marker, the end marker behind filling, a restart, a comment with HTML in it, and nothing but `0xff`. All five are now `picture_broken`. A `0xff` with a 0 behind it belongs to the pixels and is still read.
- Test: more cases in "a JPEG that ends before its first pixel is broken" (`safe.test.ts`). It fails with the old header and passes with the new one.
- Left as it is: a JPEG with even one byte of pixels is still shown, the rest grey. So text or a ZIP behind a whole JPEG header gives a picture of noise, with nothing of the text in it. The brief allows this (`any`).
- One line `- TWS18S03b (review): ...` in `docs/DECISIONS.md`.

**2. NOTE, measured again: the one red run under load.** The builder saw 1 red in 5 with 0.25 s kept back and did not repeat it with 0.5 s. On the final code, `under-load.mjs --runs 5` on `hostile.test.ts`: the test passed in all five runs, in 120 to 125 s. The tool still says `0/5 passed`, because it counts only runs under 5 s, so the `ALONE_FILES` entry is needed. With 12 busy processes on the 4 cores it also passed, slowest picture 9,572 ms. The cause of the old red stays unknown; it did not come back. The numbers in the comment of the `ALONE_FILES` entry in `vitest.config.ts` are updated.

## Are the files as hostile as the table says?

I listed the outcome, time and memory of all 500, not ten. Every file does what its name says. Of the 40 `huge` files 19 are decoded in full; 18 are refused by the limits on pixels and sides, as expected, and 3 by the memory budget. Of the 30 `slow` files 29 become a picture and one uses all its time. No `any` hides a result that is plainly wrong. Six other seeds of the cut, changed and metadata files (1,680 files): 0 exceptions, slowest 292 ms.

## The four questions, by probe with files of my own

- **Memory or time in spite of header, budget and thread.** 16 pictures, each in its own process. The most was 479 MB: a lossy WebP of 29.5 million pixels with packed, filtered transparency, asked at four widths near 2,560. This kind is not in the suite. Four used all their time and were answered after 9,513 to 9,533 ms, among them 10 MB of empty EXIF segments.
- **Many at once; does the parent notice?** 40 slow ones at once, with 1 s of work each: 10 `picture_time`, 30 `picture_busy`, and an ordinary picture worked afterwards. The longest the parent's event loop was held was 88 ms (WebP of 1.3 million empty chunks), 54 ms for the 10 MB of EXIF. S03 could not confirm its number for this; here is one.
- **What leaves with a file?** Only the parts for canvas, transparency and pixels, and none of the planted texts; the test looks at every file that comes out.
- **What a taken-over decoder reaches.** I ran no new probe: `picture-worker.mjs` is unchanged by this step, so the answer in the review of S03 stands.
- **Can waiting pictures lock others out?** Yes, for a time, as in S03: in the run of 40 two ordinary pictures were `picture_busy`. TWS1 must limit a sender; it is in `docs/DECISIONS.md`.

## Also checked by reading

- `ENDING_MS` covers both threads of a picture; limits and codes are the same.
- `memory.test.ts` two at a time still measures each picture in its own process with the same limits. The extra byte in `limits.test.ts` is needed by the repair, and the case still expects `picture_memory`. No test was weakened.
- Nothing copied, so no row in `THIRD_PARTY.md`; no new dependency. No frozen contract file changed.

## Run on the final code

- `node autobuild/steps/tws18-checks.mjs tests packages/server/test/images hostile.test.ts safe.test.ts memory.test.ts limits.test.ts`: 84 passed, 62.8 s (limit 75 s), `Hostile pictures: 500 files, 0 exceptions, slowest 9517 ms, most memory added 450 MB`.
- `tws18-checks.mjs scope`: ok.
- The full verify, line above; typecheck, lint and check were green in it.
