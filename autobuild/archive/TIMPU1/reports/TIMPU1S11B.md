STATUS: BLOCKED

The step itself is built and all its own items hold. What blocks it: the gate command `timpu1-checks.mjs tests` fails in about half of its runs, because of one test of TIMPU1S11 in files this step may not change. It fails as often on the last commit's code.

## What blocks: `hostile.test.ts`, "would be seen going out, also by a reader that catches the error"

- **What is wrong.** `test/fixtures/goes-out.ts` makes three calls one after another (`dns.lookup`, `connect`, `send`), and `test/no-network.ts` writes a frame `network` to the answer for each. That is no message of the protocol, so the parent ends the process at the first one, as it should. Whether the other two frames were written before that is chance. The test wants all three: `expected [ [ 'dns.lookup' ] ] to deeply equal [ [ 'dns.lookup', 'net.Socket.connect', 'dgram.Socket.send' ] ]`.
- **Not caused here.** `hostile.test.ts` alone, 14 runs each with one worker: 7 failed with `src` of the last commit, 5 with mine. The gate command on my final code: 1 of 4 runs exited 0; that test was the only one that failed in the other three.
- **What it does not touch.** The first call was seen in every one of 1,440 processes I started for this, so a call that goes out is still noticed.
- **Repair proposed**, not made: one way out a process. `goes-out.ts` picks one of its `WAYS` by the text it reads (say `seen dns`, `seen net`, `seen dgram`), `goOut` in `hostile.test.ts` starts a runner for each, and the test expects one call from each. No assertion gets weaker. It costs two more starts of a process, under a second. After that `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S11B` should pass every time.

## Done when

1. **`damaged.test.ts` prints the line and asserts the answers and 0 exceptions: holds.** From the run of the gate command that exited 0:

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 1010 ms; peak 231 MB; host held at most 28 ms

   The test also asserts that the 1,000 files all differ, that nothing went out, that one in ten of those read was drawn, and that no process stays. The file takes 19 to 20 s of its 28 s with one worker.

2. **Seed and counts are printed, a second run gives the same answers: holds.** Every run of the final files printed `All answers: efbbb12c63324a50`, a hash over all results. The seed is 20261223.

   Kinds of damage: `106 pdf inside, 54 pdf changed, 54 pdf cut, 54 pdf repeated, 54 pdf swapped, 53 pdf numbers, 45 docx inside, 16 docx` each of the five others, `25` of each of the five for e-mail, HTML, text and pictures.

   | Format | Files | Read | Codes |
   | --- | ---: | ---: | --- |
   | PDF | 375 | 230 | 140 corrupt, 3 encrypted, 2 unknown_format |
   | Word | 125 | 28 | 77 corrupt, 20 unknown_format |
   | e-mail | 125 | 123 | 1 empty, 1 unknown_format |
   | HTML | 125 | 108 | 14 empty, 3 unknown_format |
   | text | 125 | 118 | 7 unknown_format |
   | picture | 125 | 34 | 78 corrupt, 12 unknown_format, 1 picture_too_large |

   `Drawn: 88 of 641 read, 77 drawn, 11 corrupt; 0 processes ended`

3. **The report's lines: hold.**

Read again alone: 0 slow or ended, 40 chosen, 0 different

under-load: packages/intake-docs/test/damaged.test.ts "pdf part 01": 20/20 passed, max 3786 ms, median 3255 ms

   An earlier layout of the test, which also drew inside of a part, got 19/20 (max 5140 ms); drawing has a test of its own since.

4. **The commands of the gate note: do not hold.** `guard`, `typecheck`, `lint` and `check` exit 0. `tests` exits 0 or 1 as told above. The run with exit 0 printed `Test time: 87.0 s of 100 s for 21 files` and `Wall time: 75.0 s with default workers (exit 0)`.

Repairs: six, all in `packages/intake-docs/src`

The fixed seed shows few of them. They came from about 41,000 more files of other seeds (a script, not kept). Each case was seen to fail with the old code of its file.

- **A page lost to a promise nobody waits for** (`process/entry.ts`). When two things in a font are wrong, pdf.js leaves a failed promise behind; Node then ended the process, and the page was `page_unread`. Case: `process.test.ts`, "goes on when a promise fails that pdf.js no longer waits for".
- **Drawing a page with a picture that cannot be decoded** ended the process (`pictures/pdf-pictures.ts`, a TypeError of ours), so the whole page was `corrupt`. Now the rest of the page is drawn; a page with nothing else stays `corrupt`. Case: `pictures.test.ts`, "that cannot be decoded is no white page".
- **A GIF of 886 bytes that takes 2 GB** (`pictures/picture.ts`): its frame is larger than the size it states. Now `picture_too_large` before it is decoded. Cases: `pictures.test.ts`, four GIFs.
- **A box without an area** (`pdf/runs.ts`) for text whose font states no widths. Case: `pdf-runs.test.ts`, "whose font says that its letters take no room have a box around them".
- **An e-mail whose lines end with CR alone** was `empty` (`email.ts`; left over from TIMPU1S11's review). Case: `email.test.ts`, "lines that end with a carriage return alone".
- **Text lost in silence** (`pdf/glyphs.ts`, `pdf/runs.ts`): text in a font that pdf.js cannot load gave no letters and no word about it. Its page now has the notice `page_unread` beside the lines that were read. Case: `pdf-runs.test.ts`, "is not the same as text in a damaged font, of which nothing is known".

## Errors no reader expected

`14 Error in word-file.ts:56, 8 Error in word-file.ts:61, 3 Error in word-file.ts:84, 5 TypeError in word-xml.ts:177`. I looked at the first of each: the unzip package says the zip is invalid, cut off or packed in an unknown way, and the decoder says the XML is not UTF-8. `corrupt` is right for all; none is a fault of ours.

## Seen in other seeds, not repaired

- A PDF picture that states 2 billion bits a colour, or some damaged fax pictures, keeps pdf.js busy until the 5,000 ms end it: `page_unread`, or `time` when drawn. A PDF of 165 kB with thousands of repeated objects ended as `time` while it was opened. The limits work, and no such file is among the 1,000.
- "Slowest page read" holds only pages that came to their end. One that was ended would show in `Read again alone:`; there was none.

## Deviations:

- **20 parts, not 40**: 15 of 25 PDFs, and one of 125 for each other format. With 40 the file took about 24 s instead of 19.5 on this machine; the answers are the same, no file fewer.
- **`openReader` in a loop, not `readMany`**: `readMany` gives neither the time of a file nor whether it ended the process, and I may not change it.
- **One more test file, `test/damaged-tasks.ts`**: an entry that tells the class and place of an unexpected error, which the package's own keeps to itself. The 40 chosen files go through the package's own entry.
- **Test time.** This machine got about a third slower during the work. With 40 parts the gate measured 94.8 to 98.5 s of 100, with 20 parts 87.0 s. TIMPU1S14 and S12 may add 10 s, which is close on a machine like this one.
- **My rule for a document was too strict once**: it refused a cell of only spaces. In a text TIMPU1S04 keeps those on purpose, so the rule now leaves texts out.

Rule 14: no fuzzing package, as the brief says. `mulberry32` follows `packages/tax/test/calc-generate.ts`. Zips are made with the installed `fflate`, pictures with the installed `@napi-rs/canvas`. Nothing was copied from outside; no new row in `THIRD_PARTY.md`.

Skipped: none.

Expected changed: none.

No full `pnpm verify`: nothing outside `packages/intake-docs` and `docs/` changed. `docs/DECISIONS.md` has seven new lines.
