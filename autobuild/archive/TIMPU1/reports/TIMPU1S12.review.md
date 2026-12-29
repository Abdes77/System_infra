# TIMPU1S12 · review

The builder's line `Open: 0 high, 0 medium` did not hold when I began. I tried 302 made pages of HTML and 700 random ones, 28 PDFs, 16 Word files and a set of signs, and compared the HTML with what the installed Chromium draws. Hidden text still got through in all formats, and three of the ways in were made by this step. All below is repaired, unless it is named as a limit. With my cases `test/harden.test.ts` gave `47 failed | 97 passed` on the step's own code. Three cases for black on black came after that run, so I did not run those three against the old code. All of the file passes now.

## Found and changed

High

- **`@layer` let hidden text in (new in this step).** `.a{display:none}@layer x{.a{display:inline}}` gave the text; before the step the layer was not read and the text was left out. Layers, their order and `!important` now rank as in a browser (`html-style.ts`).
- **`background-clip: text` let hidden text in (new in this step).** Glass letters cut out of a white background counted as seen. The letters now have the colour they are cut out of.
- **A gradient of one colour took the place of the background colour (new in this step).** Hidden text was given (`linear-gradient(#fff,#fff) #000` with white letters) and seen text left out (a glass gradient over black). It now lies over the colour.
- **Black on black.** `<p style="background:#000">` without a colour was given. Text nobody gave a colour is now black, unless the page has something not read here that may colour it. This changes a choice of TIMPU1S04B and is the repair most likely to leave out text a person does see; it is counted when it does.
- **HTML, further ways:** logical names of properties, `translate`, `matrix()`, masks, far to the right, `calc()`, `not print`, `(width >= 1px)`, a rule after a stray `}`.
- **PDF:** text under a wide line, under a stencil or many thin boxes, on a stencil of its colour, white text under a dark box, and letters on or in something one can look through.
- **Word:** letters filled with a gradient of white, a theme colour made white (`lumOff`), flat lines set in the defaults of the file.

Medium

- **Seen text was left out:** white of the theme made grey (`lumMod`), a gradient to black, `position: sticky`, `zoom: 0`, an open `dialog` with `popover`, a block that sets `text-indent` back, conditions only one maker's browser knows.
- **A slow page (new in this step).** 20,000 colours over 60,000 shapes: 1.1 s before the step, ended as `page_unread` after 5.3 s with it, 3.2 s now. Not a test, as it would add 3 s.

Low

- One form sign or joiner stayed after any letter, so a value `Ann` could differ from `Ann` unseen. They stay only where a script or an emoji uses them.

## A test I corrected

`CUT` in `test/harden.test.ts` had `background` after `-webkit-background-clip`. That resets the clip, and Chromium shows no text, so the case held hidden text for seen. The order is turned round; the old order is now a case of hidden text.

## Left as it is

- Limits are in `docs/DECISIONS.md`, lines `TIMPU1S12 (review)`. The easiest ways left are combined selectors (D8), and in a PDF text under other text and `ToUnicode`.
- A page of 240,000 glyphs and 5,000 pictures ends as `page_unread` after 5.3 s. It did so before this step. 240,000 glyphs over 2,000 shapes take about 5 s (1.5 s before the step), so a slower machine may give `page_unread` there.
- Word files were judged by the format's description; there is no Word here to look with.
- The builder says that two attacks of its list were not tried. By reading: external relations of a Word file are dropped (`word-file.ts`), and the canvas is given bytes only (`pictures/canvas.ts`). I did not run them.
- The host, the protocol and the checks of pages and boxes: read, no problem found. Boxes are cut to the page before they are sent, so the stricter check refuses no honest document.

## Gate

- `guard`: exit 0, nothing out of bounds. `report`: exit 0.
- `tests`: exit 0, `Test time: 73.6 s of 100 s for 23 files`.
- KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value
- KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2454 ms; peak 407 MB; host held at most 14 ms
- KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 448 ms; peak 248 MB; host held at most 26 ms
- `verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- The full `pnpm verify` was not run: only `packages/intake-docs` and `docs/DECISIONS.md` changed, and the brief's gate note asks for it only beyond those.

Open: 0 high, 0 medium, with the written limits counted as closed, as the builder did.

No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.
