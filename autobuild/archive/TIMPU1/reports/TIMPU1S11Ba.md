STATUS: DONE

The work of TIMPU1S11B was applied from its patch, checked against this brief, and the race in `hostile.test.ts` is repaired. All figures below are from my own runs on the final code unless a line says otherwise.

## Done when

1. **`damaged.test.ts` prints its line and asserts the answers and 0 exceptions: holds.** From the last of the three gate runs:

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 854 ms; peak 236 MB; host held at most 45 ms

2. **Seed and counts are printed, a second run gives the same answers: holds.** Seed 20261223. Every run whose output I compared printed `All answers: efbbb12c63324a50`, a hash over all results; it is also the hash of TIMPU1S11B.

   Kinds of damage: `106 pdf inside, 54 pdf changed, 54 pdf cut, 54 pdf repeated, 54 pdf swapped, 53 pdf numbers, 45 docx inside`, `16 docx` of each of the five others, `25` of each of the five for e-mail, HTML, text and pictures.

   | Format | Files | Read | Codes |
   | --- | ---: | ---: | --- |
   | PDF | 375 | 230 | 140 corrupt, 3 encrypted, 2 unknown_format |
   | Word | 125 | 28 | 77 corrupt, 20 unknown_format |
   | e-mail | 125 | 123 | 1 empty, 1 unknown_format |
   | HTML | 125 | 108 | 14 empty, 3 unknown_format |
   | text | 125 | 118 | 7 unknown_format |
   | picture | 125 | 34 | 78 corrupt, 12 unknown_format, 1 picture_too_large |

   `Drawn: 88 of 641 read, 77 drawn, 11 corrupt; 0 processes ended`

3. **The lines of the report: hold.**

Read again alone: 0 slow or ended, 40 chosen, 0 different

under-load: packages/intake-docs/test/damaged.test.ts "pdf part 01": 20/20 passed, max 3729 ms, median 2984 ms

4. **The race: holds.** Both lines are from the final file.

Race: under-load: packages/intake-docs/test/hostile.test.ts "would be seen going out, also by a reader that catches the error": 20/20 passed, max 12 ms, median 3 ms

Race: `npx vitest run packages/intake-docs/test/hostile.test.ts --maxWorkers=1`, 10 runs: 10 exited 0, each `Tests 50 passed (50)`, 14.8 to 17.0 s

5. **The commands of the gate note: hold.** `guard`, `typecheck`, `lint` and `check` exit 0. `tests` ran three times one after another, exit 0 each time: 90.2, 96.4 and 95.1 s of the 100 s.

Repairs: six in `packages/intake-docs/src`, made by TIMPU1S11B, and one of a test

I took the changes out of `src` and ran the four test files: exactly the seven tests below failed. With the changes back, all 152 tests pass.

- **A promise that fails and nobody waits for ended the process** (`process/entry.ts`). Case: `process.test.ts`, "goes on when a promise fails that pdf.js no longer waits for".
- **Drawing a page with a picture that cannot be decoded ended as `corrupt`** (`pictures/pdf-pictures.ts`). Case: `pictures.test.ts`, "that cannot be decoded is no white page".
- **A GIF of 886 bytes that takes 2 GB** (`pictures/picture.ts`). Cases: `pictures.test.ts`, "a GIF with a frame of 480 megapixels is told by its frames" and "a GIF whose second frame has them is told by its frames".
- **A box without an area** for text whose font states no widths (`pdf/runs.ts`). Case: `pdf-runs.test.ts`, "whose font says that its letters take no room have a box around them".
- **An e-mail whose lines end with CR alone was `empty`** (`email.ts`). Case: `email.test.ts`, "finds the headers after a blank line and in UTF-16".
- **Text in a font that pdf.js cannot load was lost in silence** (`pdf/glyphs.ts`, `pdf/runs.ts`); its page now has the notice `page_unread`. Case: `pdf-runs.test.ts`, "is not the same as text in a damaged font, of which nothing is known".
- **The race** (`fixtures/goes-out.ts`, `hostile.test.ts`): one way out a process, picked by the text it reads. The test expects exactly one process and its one call for each of `dns.lookup`, `net.Socket.connect` and `dgram.Socket.send`. The parent is as it was.

Errors no reader expected: `14 Error in word-file.ts:56, 8 Error in word-file.ts:61, 5 TypeError in word-xml.ts:177, 3 Error in word-file.ts:84`. The first three places are the calls of the unzip package and of the text decoder, so a damaged zip or text and not a fault of ours. TIMPU1S11B looked at the first file of each class; I looked at the places in the code only.

## Known risks

- **With the default workers the package still fails now and then; the gate only prints that run.** Of 12 such runs with the final two processes side by side, one failed: `pdf-runs.test.ts`, "are picture pages when they are scans, with none of the words under them", took 5,446 ms of its 5,000. It takes 2.2 to 2.9 s in runs without `damaged.test.ts` too, so it has little room. It reads scans in the test's own process, and I did not change it: it is no case of a repair of this step.
- **"PDF: four slow pages" in `hostile.test.ts` has a clock of 1,500 ms** (`HURRY` in `attacks.ts`, not in "Owns"), which also covers opening the PDF. With three processes side by side in `damaged.test.ts` it failed in 3 of 19 runs with the default workers. With two it failed in none of 12, which makes it rarer but does not prove it gone. A longer clock in `attacks.ts` would be the full repair.
- **Test time is close to its limit.** 90 to 96 s of 100 on this machine, about 3 s of it from two processes instead of three. TIMPU1S14 and S12 are planned with 7 and 3 s more and may not fit.
- **One full `pnpm verify`, which this step does not need, exited 1**, on `tools/kpi/test/kpi.test.ts`, "runSuite": its hook waits for a database lock and passed 10 s. No line there names this package, and the file passes when run alone (22 tests). All test files of this package passed in that run. It took 1,914 s, not the usual four minutes; I did not look into why.

## Deviations:

- **A hook of its own for the test of the repair**, beyond the brief's text. With only the repair the brief describes, under-load counted 14 of 20: the test never failed, but the hook of the file read all 41 attacks first, which took 65 to 75 s beside the load, over its 70 s. Now the attacks are read once by a hook of the two groups that look at them. Every assertion is still there.
- **Two processes side by side in `damaged.test.ts`, not the three of TIMPU1S11B**, for the reason above; the brief allows both.
- **From TIMPU1S11B, kept**: 20 parts instead of the example's 40; `openReader` in a loop instead of `readMany`, which tells neither the time of a file nor whether it ended the process; the entry `test/damaged-tasks.ts`, which tells the class of an unexpected error.
- `src/email.ts`: a comment of the patch was wrapped again.

Rule 14: no search was needed; the brief says no fuzzing package. `mulberry32` follows `packages/tax/test/calc-generate.ts`; zips and pictures are made with the installed `fflate` and `@napi-rs/canvas`. No new row in `THIRD_PARTY.md`.

Skipped: none.

Expected changed: none.

No line `Verify:`, because nothing outside `packages/intake-docs` and `docs/` changed. `docs/DECISIONS.md` has three new lines.
