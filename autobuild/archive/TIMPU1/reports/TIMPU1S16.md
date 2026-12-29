STATUS: DONE

# TIMPU1S16 · Text hidden by combined selectors, and three notices

A text that a combined rule hides is no longer given to the model. What cannot be told is given as marked lines (`maybeHidden`, `hidden_unsure`), in HTML, Word and PDF. A message whose two bodies say different things has the notice `bodies_differ`. The package has 1,469 passing tests, none skipped.

Selectors: 600 compared with a browser, 0 hidden given as ordinary

(600 random pages of rules and elements of 1, seeds 51 and 52, 6,397 texts, final code, installed Chromium in `.tmp/s16/compare.mjs`. The code before this step gave 164 of these hidden texts as ordinary. One text counts as left out though seen: white letters on white in a link, of which Chromium shows only the underline.)

Attacks: beyond the brief, in `.tmp/s16`
- 67 hand-made pages against Chromium (`attacks.mjs`): nested rules, `@scope`, `@container`, `@property`, `data:` style sheets, namespaces, escapes, quirks mode, implied and moved table parts, `revert`, layers. Three faults found and repaired, each with a test case: a comment inside of a selector (`p/* x */.a`) and a name that begins with an escape (`.\31 a`) met nothing, and `@starting-style` hid a text in Chromium that was given as ordinary. Now 0 faults; the old code gave 43 of the hidden ones as ordinary.
- 500 random pages with values beyond the brief (seeds 61 and 63 of 150 pages, seed 62 of 200; the last one was run before the final small change): 1 hidden text of 5,738 given as ordinary (pushed off the page by its neighbour, see Design gaps), 4 left out though seen (3 looked at: `all: revert` against `hidden`, a turned cell where the comparison is wrong, white on a grey button). A shape cut out of a line that holds blocks was found here and is marked now.
- 14 hostile pages: at most 1.5 s of the 5 s of a page. 100,000 elements deep and wide with 1,000 descendant rules: 1.2 s each.
- 14 long e-mails (700,000 words, 2 MB of dots, brackets, addresses, digits): at most 1.4 s for the comparison. A picture text of 500,000 words ended the first version with a stack overflow; repaired.
- Word: the sign the reader marks lines with (U+FDD0), written in a file, makes no mark (a test case).

Open: 0 high, 0 medium, not counting design gaps

Design gaps:
- A font of a PDF that draws other letters than its text says (`ToUnicode`): needs the drawn page, for track TIMPU.
- HTML is not drawn: text under another element, pushed out of a small box, pulled off the page by a neighbour's margin, or over a picture or gradient of its own colour is given as ordinary.
- What only a linked style sheet or `@import` hides is given as ordinary; nothing is fetched.
- Text hidden for some widths of a screen is given, and text shown only for some stays left out, as TIMPU1S12 decided.
- The contents of a closed `<details>` are given as ordinary; what `content`, form values and `srcdoc` show is lost without a notice (TIMPU1S12).
- `hidden` under `all: revert` is left out; Chromium shows it.
- Word: text moved by `w:position`, an indent or a frame is given as ordinary; a gradient of changed theme colours counts as seen. `altChunk` stays left out with `hidden_text`, as D8 says, though Word shows it.
- `bodies_differ`: what stands only in a picture's text, or in a line of at most 12 words without a number that speaks of a browser or of leaving a list, is not noticed. An honest plain body that tells a table column by column gets the notice.

KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value

KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2834 ms; peak 407 MB; host held at most 17 ms

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 666 ms; peak 264 MB; host held at most 53 ms

For the chain session: the shapes of 10.1 changed by adding only, alike in `docs/design/part-40-documents.md` and `packages/intake-docs/src/types.ts`; tracks that declare them add the same:

    interface DocLine { line: number; page: number; text: string; box?: Box;
      role: 'text' | 'heading' | 'item';             // only lines outside found tables
      maybeHidden?: true }                           // perhaps nobody sees it, or a part of it (D8)
    type DocNoticeCode = 'hidden_text' | 'hidden_unsure' | 'bodies_differ'
      | 'pictures_skipped' | 'attachment_skipped'
      | 'table_uncertain' | 'header_renamed' | 'merged_cells' | 'encoding_guessed' | 'text_cut'
      | 'page_unread';

`hidden_unsure` has `page`, `count` and on a dense PDF page the `detail` `page too dense to check for hidden text`; `bodies_differ` has `page` only. TIMPU has to show both to the model and to the person. `autobuild/state.json` was changed before this step began and is not mine.

Rule 14: the installed packages have no selector engine that fits. `css-what` parses selectors only and is no dependency of the package, and `package.json` is not in "Owns". Neither the npm registry nor GitHub was searched, for that reason. A matcher for this step must also answer "perhaps", count its work and read a page in one pass without a tree. So parsing and matching are own code (`src/html-css.ts`, `html-select.ts`, `html-when.ts`, `html-values.ts`, `html-look.ts`); nothing was copied. `htmlparser2`, `postal-mime`, `officeparser` and `pdfjs-dist` are used as before.

## Done when

**New `test/selectors.test.ts`.** 85 cases pass: every form of 1 hides and shows again, near misses, weight and layers, states, what is marked, the bound, an ordinary newsletter without a mark. Run on the code before this step, 56 of its 62 hiding selectors failed; the other 6 are a tag, a class or an id alone, which TIMPU1S12 read already. 19 cases of marked text failed there too. The cases of 3 are in the new `test/bodies.test.ts` (32 cases: 16 honest pairs without the notice, 14 with it, 2 on limits). The 60 made-up documents keep their expected files; the honest e-mails among them get no notice.

**Cases for 2b.** `harden.test.ts`, "is marked where that is not certain": 7 of HTML, 5 of Word, 2 of PDF; `pdf-runs.test.ts`: a glyph of many letters, a page that cannot be drawn, a small dense page read with a share of 0 ms (marked, not unread, no table, what is certain still left out); `pdf-tables.test.ts`: a marked cell or header, over calls too; `parent.test.ts` and the state of a table: a mark other than `true` is refused.

**Dense pages.** Telling hidden text may take 0.3 of the page's time (1.5 s of 5 s). The two pages are made anew after the brief's description, through the real reading process, in ms with its start:

| Page | Before (brief) | Now | Under load, 8 busy programs on 4 processors | Result |
|---|---|---|---|---|
| 240,000 glyphs over 2,000 shapes | 5,000 | 1,460 | 3,275 | read as before when idle; marked under load |
| the same, half of the shapes over the text | not measured | 2,341 | 3,219 | marked |
| 20,000 colours over 60,000 shapes | 3,200 | 2,358 | 4,267 | marked |

My first page is lighter than the one of TIMPU1S12: the old code reads it in 1.1 to 1.2 s here, not in 5 s. On the second one the old code took 8.4 s. So whether a page is marked can depend on the speed of the machine; it is never ordinary text by that.

**Compared with Chromium:** the line `Selectors:` above.

**The gate commands:**
- `timpu1-checks.mjs guard TIMPU1S16`: `nothing out of bounds`, exit 0
- `timpu1-checks.mjs tests TIMPU1S16`: `Test time: 89.5 s of 100 s for 29 files`, exit 0 (94.6 s in another run); default workers 59.9 s, exit 0. This step adds about 2 s.
- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `timpu1-checks.mjs report TIMPU1S16`: run after this file was written
- No full `pnpm verify`: no file outside of the package, `docs/` and my `autobuild` files changed.

## Other means a rule can see without drawing (HTML)

"Before" is what one tag, class or id, or the element itself, could say already. For all of them this step adds combined selectors, and the mark where it is not certain.

| Means | Covered since | Case | This step adds |
|---|---|---|---|
| colour equal to the background, both stated | before TIMPU1S12 | `html.test.ts` HIDING `color:#123456;background-color:#123456` | `var()` set once; mark for outline, shadow, no stated colour on black |
| font-size 0 and 1 px | before TIMPU1S12 | HIDING `font-size:0`, `font-size:1px` | mark for a size in `em` or `%` that gets as small |
| off-screen position | TIMPU1S12 | `harden.test.ts` `position:absolute;left:-9999px` and others | - |
| opacity 0 | before TIMPU1S12 | HIDING `opacity:0` | mark for a value that is not worked out |
| `visibility: hidden` | before TIMPU1S12 | HIDING `visibility:hidden` | - |
| clipped to nothing | TIMPU1S12 | `harden.test.ts` `clip-path:inset(50%)`, `clip:rect(0,0,0,0)` | mark for `clip` without a position, and for a line cut to a shape |
| the `hidden` attribute | before TIMPU1S12 | `html.test.ts` "the attribute hidden" | mark when a rule gives the element a `display` |
| `aria-hidden` | never hidden | none | nothing: a person sees it, so it is given; D8 says so |

## Text that TIMPU1S12 left out: certain or not

| Text | Now |
|---|---|
| HTML: no stated colour on black | not certain, marked |
| HTML: `transform`, `content-visibility` on a word in a line; `clip` without a position | not certain, marked |
| HTML: white letters with an outline or a shadow | not certain, marked |
| HTML: large letters made small by `scale()` | judged by the size that is drawn |
| HTML: what an `@supports` asks for that is not worked out | not certain, marked |
| HTML: `font-size` in `em` or `%` under 2 points; `hidden` against a rule | not certain, marked |
| HTML: `hidden`, `display:none`, size, place, opacity and colour that are stated | certain |
| Word: white or clear letters with an outline, a shadow or a glow | not certain, marked |
| Word: an unknown element whose contents stay; a note under a white or tiny mark | not certain, marked |
| Word: `w:vanish`, white on no shading, under 2 points, flat lines and rows, deleted text | certain |
| Word: comments, `altChunk` | left out as D8 decides, not by certainty |
| PDF: render mode 3 and 7, size, outside, layer off, opacity, white on white, covered, not in the drawing | certain |
| PDF: a glyph of more than 8 letters | certain under a tenth of its height for each letter, else marked |
| PDF: letters under 3 pixels in the drawing; white or covered text of a page that cannot be drawn; a dense page | not certain, marked |

## Expectations of existing cases that changed

- `harden.test.ts` "HTML: on black, in the black of the browser": marked, not left out (2b).
- `html.test.ts` `font-size:.01em` and "the attribute hidden, against a rule": taken from the lists of hidden text; both are expected as marked in `selectors.test.ts`. A browser can draw both.
- `html.test.ts` "reads no rule for print and none with a combined selector": its page hides the text by `p.x` and `div p`, so it is left out now, as this step asks. Renamed.
- `email.test.ts`, five messages whose made-up bodies differ ("both, with a table", "both, without a table", "hidden text beside a table", "HTML around an attachment", "remote pictures"): the notice `bodies_differ` is added; nothing else of them changed.
- `pdf-tables.test.ts`: the made-up pages have the new member `unsure: 0`. `shapes.test.ts`: the two codes in the list of types.

Deviations:
- Past a bound all text that follows is marked, not only what the remaining rules may meet: a rule that is not read may meet anything.
- A selector that cannot be parsed marks everything, although a browser drops its rule; the brief asks for that.
- The two dense pages are not the files of TIMPU1S12, which were not kept.

Skipped: nothing.
