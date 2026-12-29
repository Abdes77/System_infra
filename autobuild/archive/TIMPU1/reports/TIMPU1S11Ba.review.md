# TIMPU1S11Ba review

The 1,000 damaged files end as expected and the race is repaired. One of the step's repairs in `src` was incomplete; it is finished now, with two cases. No frozen contract file, made-up document or expected result was changed, by the step or by me.

## Found and repaired

1. **Medium: a small GIF could still take 1.9 GB** (`packages/intake-docs/src/pictures/picture.ts`). The step compared the width times the height of each frame with `maxPixels`. The canvas also makes room for where the first frame stands. A GIF that states 40 by 40 pixels, with one frame of a single pixel at 24,000 / 20,000, was read as a good picture of 24,001 by 20,001 and took 1,929 MB, over the 512 MB of 10.1. The same held for a wide frame far down.
   - Now the picture together with each frame, where it stands, is compared. Both files are `picture_too_large`, at 97 MB. GIFs whose frames stand a little outside are read as before.
   - Cases in `pictures.test.ts`: "a GIF whose frame of one pixel is far outside" and "a GIF with a frame as wide and one as high". Both fail on the step's code.
   - `docs/DECISIONS.md` has one line for it.

## Found and left

- **Low: a letter without width exactly on the right or bottom edge of a page** still gives a line whose box has no area (tried at x = 400 of 400 and y = 0). The step's least width is cut off at the edge. It needs a font that states no widths and a place exactly on the edge, and nothing of the letter is on the page. A repair would change which text counts as `outside`, so I left it.

## Checked without a finding

- **The race:** each way out has its own process and its one call is expected by name; no way out and no assertion was dropped, and the parent is unchanged. The attacks are still all read and asserted.
- **`damaged.test.ts`:** counts by format, 1,000 different files, 199,934 bytes at most and 47 over 50 kB; the rules of a document; files read again alone count; the seed gives the same answers (`efbbb12c63324a50` in both of my printed runs).
- **`unhandledRejection` in `entry.ts`:** an error of the job loop itself still ends the process with code 1 (tried with a small program), so it does not hang there.
- **The errors no reader expected:** the places in `word-file.ts` and `word-xml.ts` are calls of the unzip package and the text decoder on damaged bytes, as the report says.
- The repairs in `email.ts`, `glyphs.ts`, `runs.ts` and `pdf-pictures.ts`, each with its case.

## Commands, on the final code

- `guard`, `typecheck`, `lint`, `check`: exit 0. `report`: complete.
- `tests` three times one after another: exit 0 each, 72.7, 77.9 and 78.6 s of 100 s. The last run:

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 544 ms; peak 243 MB; host held at most 39 ms

- `hostile.test.ts` whole with one worker, 10 runs: 10 passed, 50 tests each.
- under-load: packages/intake-docs/test/hostile.test.ts "would be seen going out, also by a reader that catches the error": 20/20 passed, max 12 ms, median 3 ms
- under-load: packages/intake-docs/test/damaged.test.ts "pdf part 01": 20/20 passed, max 3646 ms, median 2789 ms
- No full `pnpm verify`: nothing outside `packages/intake-docs` and `docs/` changed, so the gate note asks for none.
