# Review of TIMPU1S04B

## Found and changed

Each was seen by running the reader, most of them next to Chromium. All have a case in `test/html.test.ts` (84 tests, 77 before).

1. **High: hidden text in a table** (`src/html-tree.ts`). `<table><noscript><tr><td>x</noscript>…` gave the row of the `<noscript>` as the header of the found table. What stands in a `<noscript>` now begins and ends nothing around it.
2. **High: the rest of a page lost, without a notice.** The tokenizer was not told when it is in a drawing, so `<svg><title/>…</svg>` (also `<style/>`, `<script/>`) made all that follows the text of that title. The first pass did not count those elements either. All three passes now follow drawings.
3. **High: the rest of a page taken as hidden** (counted, but lost) after `<noscript><p>x</noscript>` and after a hidden `<select>` or a `<datalist>` whose `<option>` has no end tag. A second `<noscript>` in the first also switched off every later `<style>`, which showed hidden text.
4. **Medium: a `<font>` in a `<template>`, or a link in a drawing, went on after it.** White in a template hid the text after it; a link in a drawing made white text on white seen.
5. **Medium: an end tag of something around an unclosed drawing was ignored** (`<td><svg><path></td>`): the cells after it were lost as a "picture". `</b>` and the like reached across an open `<select>` or `<button>`.
6. **Medium: time that grows with the square.** 20,000 `<b><div>` with their `</b>` at the end took over 60 s, now 0.1 s: only the last three equal ones are taken out from around blocks, as in browsers. So did a rule of a million `;` in `src/html-style.ts`, now 0.07 s.
7. **Low: seen text left out** when `min-width` or `min-height` gives room to an element with size 0 that cuts off its content.
8. **Low: the comments of `visit` and `giveHtml` said that nothing was given before `too_large`.** That does not hold when only the formatting elements that are opened again are too many. The comments say so; TIMPU1S05 must drop what it was given when the answer is null.

Three lines in `docs/DECISIONS.md`. The test count and time in the step's report are from before this review.

## Seen and left

- Compared with Chromium on 9,000 random pages of these tags (a script of mine, not kept): pages that show a hidden word 88 before, 31 now; pages that lose a seen word 118 before, 49 now. I looked at about twenty of the rest: all very broken nesting, such as a `<font>` without attributes in a drawing, a `<select>` in a `<select>`, and table parts without a table.
- A comment or an attribute that holds `</noscript>` inside a `<noscript>` is read differently from a browser. Someone who wants to can show hidden text that way, as with the combined selectors D8 already names.
- `flex: 1; width: 0; overflow: hidden` is left out and counted. `font: 0` without a font name is no valid style but hides here. `height: 0` with `overflow-y: hidden` or `overflow: auto` is not seen as hiding, nor is `-webkit-text-fill-color`.
- A page without a doctype: browsers do not pass size and colour on to a table there; this reader does, so such text can be left out, and is counted.

## Checked without a finding

- Style rules: order, `!important`, escapes, comments, strings, `@media`; colours, backgrounds, opacity; spans, sections, titles, layout tables and names of tables; what `too_large`, `empty` and the notices answer.
- 1.3 million random broken pages without an exception; seven hostile pages of up to 25 MB, each under 1 s.
- No expected file of the made-up documents and no frozen contract file was changed by the step or by this review. The colour table has its row and its notice; nothing else was copied.

## Commands

`guard`, `tests` (14.2 s of 100 s for 10 files), `report`, `verify --only typecheck`, `--only lint`, `--only check`: each exit 0 after the last change. No file outside `packages/intake-docs` and `docs/` was changed, so the full `pnpm verify` was not run, as the gate note says.
