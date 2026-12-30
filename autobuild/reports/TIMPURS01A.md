STATUS: NOT GREEN: waiting for the merge of main before the whole verify

The code, the tests and the decisions are finished. No whole `pnpm verify` was started: the coordinator merges main first
(message of 30 December 2026). After it: the whole run, then its line and the first line of this report. Every other check
of the step passes.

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
- **A full verify at exit 0: open**, see above.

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

Found in reading, not changed (`readPage` has to give what it gives today; the look at a drawing has neither fault):
1. `draw` in `visible.ts` leaves out all texts but the doubtful ones. A doubtful visible word can so shift along its line over a
   faint one, which then counts as seen. A made page shows it for the drawing's own test; a file could use it to have planted
   text read as ordinary text.
2. `walk` does not count a text whose font could not be loaded and that is in mode 3; pdf.js does, so the numbers after it are one off.

Seconds added: 18 (`hidden-drawn.test.ts` 17.7 s alone; `cuts-caller.test.ts` 3.3 s against 3; `cuts.test.ts` 28.5 s against 30). Over the
10 s of the step: every page of every PDF is drawn and looked at in two processes, the brief's own proof. The target won.

Tests corrected:
- `cuts.test.ts`: `hiddenText` is now `none` where S01R expected `unknown` (documents, and the call with no pictures).
- `cuts-caller.test.ts`: the same; and each made answer now has the new message before `done`, without which it is no answer.
- `pdf-runs.test.ts`: its made pages moved to `hidden-pages.ts`; no expectation changed.

Deviations: (each with its line in docs/DECISIONS.md)
- A page with no text at all is `none` without opening the second document.
- Texts are counted anew instead of taken from `Glyph.show`, and all texts of a line are drawn together, for the two faults above.
- `likeABrowser(false)`: pdf.js keeps the browser's decoder for the whole process, so covered text was missed after a drawing.
- A letter that says it is a blank and cuts what follows it gives `unknown`.
- A process that stops between the value and `done` gives `unknown`, not the value.

Existing code: nothing was searched outside; this is glue around pdf.js and this package. No dependency, no copied file.

Mutations tried by hand, each caught by a test: the decoder left on, blanks skipped as in reading, the old numbers, lines not kept
together, undecoded pictures ignored, `dense` ignored, a page that cannot be drawn ignored, doubtful glyphs ignored, counts not
compared, a wrong answer taken for a stop.

Verify notes: no whole run yet.

Time notes: none.

Skipped: none.
