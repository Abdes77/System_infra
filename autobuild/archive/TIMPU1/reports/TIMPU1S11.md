STATUS: DONE

Limits and built attacks, first half of KIMP32. 41 attacks, each through the public `readDocument` or `drawWith`, each in a process of its own with the network closed.

## Done when

1. **`hostile.test.ts` prints the line, all measured, and asserts the answers, 0 exceptions, no network call.** `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S11` (exit 0) printed:

KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2899 ms; peak 406 MB; host held at most 31 ms

   In the full verify run, beside the whole suite: 3280 ms, 405 MB, 18 ms. The 1,000 damaged files are not part of this step (TIMPU1S11B).

2. **`limits.test.ts` passes; no reading process is left.** 9 tests, 2.3 s. Each member of `DocLimits` just inside and just over, `signal` before and during. Behind each limit stands what would give another answer or fill the memory. Both files end with an `afterAll` that expects none of the processes they started to be alive.

3. **The report's lines**: `KIMP32 attacks:` above, `Repairs:` and "Near a limit" below.

4. **The commands of the gate note**: `guard` exit 0 (nothing out of bounds); `tests` exit 0 (`Test time: 61.6 s of 100 s for 20 files`, wall time 48.5 s with default workers); `verify.mjs --only typecheck`, `lint`, `check` exit 0 each.

Verify: exit 0 in 1423.4 s

   63,323 tests passed, 48 skipped by the suite itself, none of them in this package. After it began only `docs/` could have changed, and nothing did; this report was written after it.

Test time of the two files: 14.7 + 2.3 = 17.0 s in the gate's run, 14.8 + 2.5 = 17.3 s in the full run, 18 s allowed. That is close. A run before I rearranged the lanes took 18.4 s, so a slower machine can pass 18 s; the script judges only the 100 s.

Repairs: six, all in `packages/intake-docs/src`

Each has its case in `hostile.test.ts`; the figures before and after are of single runs here.

- **Styles that hold the reader for ever** (`html-style.ts`). A `width` or `opacity` of a million digits, or a `color` with a million spaces, was tried in every way to divide it: no answer after 60 s with 5 MB. Three patterns rewritten. Case: "HTML: styles of a million digits and spaces" (383 ms), and "a style says the same as before".
- **A long Word table with merged cells in every row** (`word-story.ts`, `word.ts`, `html-table.ts`; seen in TIMPU1S06's review). It could not be cut into pieces: 13,500 rows took 483 MB of 512. Now about 250 MB, and 2.5 s instead of 3.0 s alone. Case: the attack of that name, with its count of 26,998 merged cells. Beside it I read 400 random files with merged, wide, deleted and nested cells with the old code and the new, cut into very small pieces: the same documents (a script, not kept).
- **1,900 headers in a Word file** (`word-file.ts`; TIMPU1S06's review): the list of the zip was gone through for each part. 2.6 s before, 0.8 s now, alone. Case: "Word: 1,900 headers".
- **A PNG without its pixels** (`pictures/picture.ts`) was read as a good picture when its header stated more than there is. Now `corrupt`. Cases: "PNG: one without its 49 million pixels", and small ones with see-through rows and in passes, whole and cut off.
- **A text of 20 MB in HTML** (`html.ts`; TIMPU1S05's review) took 495 MB and 3.3 s; now 220 MB and 1.0 s, because it is looked at in pieces. Case: "HTML: a text of 20 MB", and three texts with a character, a line end or hidden signs just where they are cut.
- **An e-mail under the line of a mailbox** (`kind.ts`; TIMPU1S05's review) was read as text, its HTML source and hidden words included. Now it is an e-mail; a mailbox with several messages is `unknown_format`. Case: "a message with the line of a mailbox above it ...".

## Near a limit

Figures of the gate's run; limits 5,000 ms and 512 MB.

- "Word: merged cells in every row of a long table": 2,899 ms, 254 MB. With four processes side by side it took up to 4,626 ms, so the test now runs it beside two others only. On a machine half as fast it ends as `time`.
- "PDF: a million objects": 406 MB; opening 1,723 ms, the page 1,609 ms.
- "PNG: one without its 49 million pixels": 309 MB.
- "Word: 1,900 headers": 1,464 ms. All others are under 1,300 ms and 220 MB.
- Ended by `maxMemory`: the page of 10 million operators, the page of 800 MB, the list of objects of 800 MB, the picture of 600 MB. Ended by the clock: 2 million lines drawn (at the shipped 5,000 ms) and the four slow pages.

Tried by hand and not among the attacks (three side by side, limits of 12 s, before the repairs): about 45 more files. None threw or went out. At the shipped limits these end as `time` or `unpacked_too_large`: an HTML page with a 20 MB style sheet (5.3 s), 20 MB of `<`, 900 open `<font>` around 200,000 `<div>`, a Word row of 70,000 cells, 290,000 Word elements that each name a namespace.

## Deviations:

- **The four slow pages do not run at 5,000 ms.** Three of them would take about 17 s of the 18. In their place: 1,500 ms a page and two pages a call, so the answer `time` comes in the second call after the third page.
- **Attacks whose answer is not a clock have no clock** (60 s), so that a busy machine does not change the answer. Their times are measured instead, and "slowest page read" also holds documents that ended with a code and the opening of a PDF: stricter than the brief, which asks for pages read only. Three of the review's four files therefore end by memory or a count, not by a clock.
- **Four attacks have a `maxMemory` of 300 MB** to save test time, the page of 10 million operators and the page of 800 MB among them. The answer is the same at 512 MB (seen when they were built).
- **"Just over" for `maxMemory`** is 100 MB under and 50 MB over what the same file takes: the runner looks every 25 ms, and memory differs a little from run to run.
- **`maxPageMs` and `maxMs` in `limits.test.ts`** are tested with a made-up process and made-up time (999 and 1,001 ms): with a real one "just inside" would hang on the machine.
- **One file beside those of "Owns"**: `test/watch.ts`, the runner that measures and sees the calls. TIMPU1S11B needs the same figures and can use it.
- **A picture of 600 MB in a PDF that says 10 by 10** ends as `picture_too_large` by memory, although the picture it states is small: pdf.js unpacks everything first.
- **Not repaired:** text under a picture that pdf.js leaves out for its size is still given without a notice (TIMPU1S07's review). `docs/DECISIONS.md` has it as a limit that stays.

Rule 14: no package builds such attacks (the brief says so), so none was searched for. Used: `test/pdf-write.ts`, `node-runner.ts` and `read-many.ts` of earlier steps, `node:zlib`, and `Unzlib` of the installed `fflate`. The zip writer of `word.test.ts` is not exported and packs its parts itself, so `attacks.ts` has a small one that takes parts already packed. Nothing was copied; `THIRD_PARTY.md` has no new row.

Skipped: none.

Expected changed: none.
