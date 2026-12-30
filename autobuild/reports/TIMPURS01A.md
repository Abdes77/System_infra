STATUS: DONE

The code, the tests and the decisions are finished. The step was reworked on 30 December 2026 after main (44b7b2e62c, with pull
request 324) was merged; where a section below says otherwise, this one holds.

## The rework

- **One judgement.** `pictures/hidden.ts` asks `hiddenGlyphs` of `pdf/visible.ts` (`ofDrawing`), as reading does. The step's own
  judgement is gone, `pictures/shown.ts` of the first review with it. `walkPage`, `fontOf` and `brokenWords` of `pdf/runs.ts` are shared.
  With `ofDrawing` unset nothing of reading changed.
- **Answers.** One pixel that differs without the texts with a hidden or doubtful letter: `some`. A page in doubt as a whole, a
  picture too large to be looked at, a letter without a place, and a word of which only a part is seen: `unknown`.
- **The ten tests** that waited for main are in; `hidden-drawn.test.ts` has 142 tests, all pass.
- **Every PDF of the package, first page, upright and at 90:** `none`, before and after. A call takes (warm, middle of 5, before and
  after): text-01 191 and 178 ms, text-06 240 and 161, clean-02 238 and 191, scan-07 196 and 209, scans without a layer 80 to 94 and
  83 to 105. A first call with the start of its process: clean-02 640 and 591 ms; twelve at once: 3.5 and 3.4 s.
- **Memory:** the largest scan without a layer 446 to 450 MB; with one the process is ended and the answer is `unknown`.
- **Bands overlap by 150 rows**, a commit of its own (0561ce59a9); design D5 says so. The new test fails at 84.
- **A test starts fewer processes at once** (`cuts.test.ts`, `compare`): with six heavy files side by side the look of two honest pages
  ran out of its time while fifteen processes started. Every check is as before; three such runs passed after it.
- **Outside "Owns":** `src/pdf/glyphs.ts` (`unplaced`) and `src/pdf/shown.ts` (`isByColor`), because main's judgement stands there now,
  and design D5 for the overlap.

## Done when

- **`hidden:` and `caller:` pass with the counts: met.** The step's first check: exit 0, 202 tests passed.
  `hidden-drawn.test.ts` alone: 109 passed (25 asked). `cuts-caller.test.ts`: 29 passed (18 asked). `cuts.test.ts`: 64 passed.
- **Every older test of the package passes, those of `readPage` unchanged: met.** `pnpm test packages/intake-docs/test/`:
  32 files, 1,764 tests passed. In `pdf-runs.test.ts` no expected value changed; its pages moved to `test/hidden-pages.ts`.
- **0 pages with a trace get `none`: met for every page tried.** The truth is the same page written without the text and drawn by
  the same code. Each of the 38 pages under `Forms:` got `some` where a pixel differs and `none` where none does. Text that
  is not reached gives `unknown`.
- **No page fails or loses a picture because of the look: met.** The JPEGs are byte for byte the same when the look has no time,
  loops through the whole clock, fills the memory or crashes (real processes); each time `ok` with `unknown`.
  Once, by a script that is not kept: 396 JPEGs of the 44 documents (turns 0 and 90, cut and `drawPage`) against the code
  of HEAD: 0 different.
- **Typecheck, lint, check: met.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **A full verify at exit 0: met.** `pnpm verify` on the merged tree (e57ada5ff3), `.tmp/timpurs01a-verify.log`: 3,509 files and
  154,174 tests passed, 41 and 89 skipped; `verify: ok in 3464.0 s`, `exit 0`.

Interface: the signature of S01R did not change. On the wire there is one message more, `{ type: 'hidden', hiddenText }`,
after the last picture and before `done`. `DrawTaskInput` has `since`, which the entry sets. `cutWith` in `draw.ts` is
`drawCuts` within other limits, for the tests; the package does not export it.

Forms: (38 pages, 1,344 wide; pixels that the text changes, and by how much of 255 at most)

| Form | With a trace: `some` | Without: `none` |
| --- | --- | --- |
| layer | none possible: a layer that is off is not drawn | 1 page |
| mode 3 | none possible: nothing is painted | 1 page |
| mode 7 | cuts a shape: 271,488 and 890,544 px, by 255 | nothing follows it |
| opacity | 0.04: 3,152 px, by 11 | 0 |
| small | 1.9 points: 94 px, by 181; three more of 46 to 220 px | flat on its line; 0.001 points |
| outside | an edge on the page or in the clip: 1,668 and 1,112 px | 5 pages |
| white | 0.95 to 0.97: 1,590 px, by 13 | 5 pages |
| covered | taller than the picture over it: 831 px | under a picture; under tiles |
| unseen | 0.53 on 0.5: 1,567 px, by 7; a pattern of 0.97: 1,466 px, by 8; glyphs that say more: 79 px | 5 pages |
| doubtful | a letter that says two words: 1,795 px | not made: what shows nothing is hidden for certain |

Also tried: a trace of exactly one pixel; one step of colour (254 on 255); 200 wide, turned, and with `/Rotate`; near-white
letters that say they are a space, a no-break space, a character of no width or a byte order mark (`some`); ordinary
spaces (`none`).

Not reached by the walk:
- text inside of a tiling pattern, also a pattern in a pattern: `unknown`;
- text inside of a Type 3 glyph that the page uses: `unknown`.

Reached, so judged like any other: forms, annotations, soft masks.

Documents: all 34 PDFs of the package on every page, both border documents with their 26 pages, 400 wide: `none`; the first
pages and those with values also at 1,344, upright and at 90, by the real process: `none`. All photos: `none`. Only scan-07 has the
layer of a scanner; it looks the same without it.

Cost: (ms of a call, the middle of 10 in a process that runs already; the scans of 600 dots and more: of 5, with the start)

| Page | Without the look | With it |
| --- | --- | --- |
| text-01, text-06, clean-01 | 98, 98, 98 | 127, 121, 114 |
| scan-01, no layer | 72 | 73 |
| scan-07, with a layer | 81 | 162 |
| A4 at 600 dots an inch, no layer / with one | | 533 `none` / 1,207 `none`, 405 MB |
| Largest scan (50 megapixels), no layer / with one | | 638 `none`, 441 MB / 1,010 `unknown` |

**The largest scan with a text layer gets `unknown`** with all its pictures: its pixels do not fit into the memory beside the
drawing, so the process is ended. The brief allows it.

For the chain session: the field is live. Hold back every picture whose `hiddenText` is not `none`. It is about text objects of a
PDF by the limits of D8, not about faint writing in a scan, and it never makes a document safe. Honest pages will be held
back too: one operation with hidden and visible words, text in a pattern, very large scans with a text layer.

A fault in telling hidden text, repaired in S01B.

Seconds added: 18 (`hidden-drawn.test.ts` 17.7 s alone; `cuts-caller.test.ts` 3.3 s against 3; `cuts.test.ts` 28.5 s against 30). Over the
10 s of the step: every page of every PDF is drawn and looked at in two processes, the brief's own proof. The target won.

Tests corrected:
- `cuts.test.ts`: `hiddenText` is now `none` where S01R expected `unknown` (documents, and the call with no pictures).
- `cuts-caller.test.ts`: the same; and each made answer now has the new message before `done`, without which it is no answer.
- `pdf-runs.test.ts`: its made pages moved to `hidden-pages.ts`; no expectation changed.

Deviations: (each with its line in docs/DECISIONS.md)
- A page with no text at all is `none` without opening the second document.
- A fault in telling hidden text, repaired in S01B.
- `likeABrowser(false)`: pdf.js keeps the browser's decoder for the whole process, so covered text was missed after a drawing.
- A letter that says it is a blank and cuts what follows it gives `unknown`.
- A process that stops between the value and `done` gives `unknown`, not the value.

Existing code: nothing was searched outside; this is glue around pdf.js and this package. No dependency, no copied file.

Mutations tried by hand, each caught by a test: the decoder left on, blanks skipped as in reading, undecoded
pictures ignored, `dense` ignored, a page that cannot be drawn ignored, doubtful glyphs ignored, counts not compared, a wrong answer taken for a stop.

Verify: exit 0

Verify notes: one whole run, started by the coordinator on the clean tree at 06:00 UTC on 30 December 2026; the builder read its
end. Before it, on the merged tree, the builder ran the step's nine narrow checks: exit 0 each (202 and 510 tests passed).
Attempt 1 was refused by the gate because of the coordinator's merge of main during the step, not because of the work.

Time notes: none.

Skipped: none.
