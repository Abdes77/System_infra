# Review of TIMPU1S16

Problems were found and repaired. The builder's `Open: 0 high, 0 medium` did not hold: hidden text of an HTML page reached the
reader's output as ordinary text in many simple ways. Each was confirmed in the installed Chromium. All repairs are in the working tree.

## Found and repaired

**High: hidden HTML text given as ordinary text (D8)**

1. A later value a browser refuses cancelled the hiding one: `left:-9999px;left:nowhere`, `display:none;display:block none`, about 25 forms
   over place, size, colour, font, filter, mask, transform and animation. New `src/html-sound.ts` holds a strict grammar; a value it does
   not know is only perhaps said, the one before may still hold, and the text is marked.
2. The same for selectors: `p,q:hover(a){display:block}`, `[1a]`, `q::unknown`, `q:nth-child(x)`. A browser drops the whole rule.
3. `var()`: `--x:initial` and its like with a fallback, a value that comes to nothing, values in animations and frames.
4. Rules that were not read or were lost: declarations after a nested rule, `@namespace`, escapes and comments in at-rules and in `media`,
   `@import"data:..."` and `<link>` of a `data:` address in several spellings, unsure rules with the same value as a sure one.
5. Rules that show text again but do not hold: `<style type="text/css ">`, a page whose own `style-src` forbids its styles.
6. `:focus` and `:focus-within` on a page with `autofocus`; `inherit` and `unset` of place; `all:revert-layer`; colours without `#`
   on a page without a doctype; far `right` and `bottom`; `font-size-adjust`, `offset-path`, `backface-visibility`, mask size, scaling
   off the page.
7. Signs that CSS does not count as spaces (U+00A0, U+000B, the Kelvin sign) and escaped signs: `display:none;display:<U+00A0>block`.
8. Places: `foreignObject`, a collapsed column, `progress`, `meter`, text straight in `select`, `mphantom`, `semantics`, MathML colours and
   sizes, declared shadow trees.

**High: a hostile page stopped the reading.** `[constructor^=a]` threw a TypeError, so the document was refused.
`[constructor]{display:none}` left out a table that is seen.

**Medium: seen text left out as certain.** `body{height:0;overflow:hidden}`, `right`/`bottom` just under 0, a filling
(`-webkit-text-fill-color`) of a value that is not worked out over white letters, CDATA outside of a drawing.

**Medium: work that was not counted.** Very many declarations, frames or `var()` for each element. It is counted now.

**Medium: Word.** A part of a formula that only takes its room (`m:phant` with `m:show` off) was ordinary text; it is hidden text now.

**Low: a wrong test.** `hostile.test.ts` said `opacity:0.e0` hides. Chromium refuses the value (`CSS.supports` is false, the opacity stays
1) and shows the text. The case says `0.0e0` now; `1.e0` is a case of `selectors.test.ts`. No other existing test changed.

**Tests added:** 257 lines in `selectors.test.ts`, one case in `harden.test.ts`. On the code before this review 72 of the 173 tests of
`selectors.test.ts` fail; now all pass.

**Documents:** D8 in `docs/design/part-40-documents.md` corrected, five lines at the end of `docs/DECISIONS.md`.

## Open

No high and no medium that I know of, not counting the gaps below. Hidden text is still given as ordinary in these:

- PDF: text under much larger letters, or on such letters in its own colour (a 900 point `I` was tried). **Not named before**; D8 names it now.
  Not repaired: both drawings that are compared leave the other letters out, so it needs another comparison.
- HTML, letters cut out of a background (`background-clip:text`) in a box less high than its text: found on one random page. Not named in D8.
- HTML, named by the builder: text under another element, lines pushed out of a small box, text pulled off by a neighbour's margin, a
  closed `<details>`, rules for some kinds of screens (`hover`, dark, widths).
- `bodies_differ`: the text of a picture is not compared. `Price: 40 EUR` against `Price: €40` gets the notice (accepted: only a notice).

## What I ran, with results

- Gate commands on the final code: `guard`, `tests`, `report`, `verify --only typecheck`, `lint`, `check`: all exit 0. Test time 90.8 s of
  100 s for 29 files. KIMP31 0 wrong cells, 1912 of 1912 places; KIMP32 41 of 41 attacks, 1000 of 1000 damaged files, 0 exceptions.
  As the gate note says, these replace the full `pnpm verify`, which I did not run.
- `check` failed once on my own test (`logical-css`: a `left:` in a line with `style`). I changed the case to `top:`; it tests the same.
- Random pages against Chromium's pixels, last batch of 560 pages (seeds 901 to 904), 6,181 texts: 0 hidden given as ordinary; the code
  before gave 235. 3 listed as seen but left out: 2 in a box 1 pixel wide, 1 an artefact of the comparison. 5 pages skipped, as Chromium
  drew them differently twice. Only the Word repair and tests came after this batch.
- The batch before (seeds 801 to 804, 800 pages): 14 given as ordinary. 5 were colours without `#`, repaired. The others are the gaps of
  the small box and of `background-clip`. One of its two left out led to the repair of the filling; the other is nearly clear text.
- About 200 hand-made pages against pixels: 7 differences on the final code. 4 are gaps named above, 3 are artefacts (a box that shrinks
  when its text is taken out).
- 15,542 pairs of value and property accepted though `CSS.supports` refuses them; 2,207 after the repairs, nearly all in properties that
  hide nothing here (`white-space`, `text-shadow`, parts of `animation`). This was not repeated after the last small changes.
- 41 hostile pages of my own: at most 1.5 s of the 5 s of a page.
- 44 style sheets and pages of `node_modules`, before and after: only the two of react-day-picker differ (19 marked lines, 11 before);
  nothing more is left out.
- 41 e-mails for `bodies_differ`: 39 as expected, the two others are named above.
- PDF: 49 made pages (render modes, clips, shadings, patterns, blending, annotations, forms, masks, sizes): only the large letters fail.
- Word: 43 made files (outline and shadow on and off, tables, lists, notes signs, themes, changes, formulas): only the phantom failed.

## What I read

The brief, the builder's report, the diff of the step, D8 and 10.1, the step's lines of DECISIONS, and all of the HTML reader. In the PDF
part `visible.ts` whole and the diffs of `lines`, `read-pdf`, `resume`, `runs`, `table-pages`; in the Word part `word.ts` and the parts of
`word-story.ts` and `word-look.ts` the step touched. `maybeHidden` was followed to every use: line, table, heading, e-mail
comparison, protocol and resume keep or check it; no package outside of `packages/intake-docs` uses it yet.

## Rules

- Frozen contract files changed: none, by the step or by me.
- Nothing was copied; `THIRD_PARTY.md` has no new row. No new dependency. No stub found.
- For the chain session: `autobuild/state.json` was changed before I began; I did not touch it.
