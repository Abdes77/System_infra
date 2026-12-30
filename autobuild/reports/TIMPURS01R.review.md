No changes needed.

Reviewed: `git diff 0521a5bb60 85b4a8d505`, against the brief, Q40.700 and Q40.715, and the test repair 0521a5bb60. Nothing in the
code was found wrong. Three notes for others stand under "Notes"; the first matters for TIMPURS01A.

Changed after the whole verify: nothing

No frozen contract file and no path outside "Owns" was changed by the step.

## What was checked

| Checked | Outcome |
| --- | --- |
| The step's 13 checks, run one after another | all exit 0 (cuts 63, caller 15) |
| `hostile.test.ts` alone | 51 passed |
| `cutBands`, `wholeImage`, `cropPlace` against the same functions of 0521a5bb60 | 23 page sizes (made-up pictures, 1 by 1 to 1,344 by 5,000), 4 turns, boxes also outside of the page: 1,048 pictures, 0 different bytes; ids, sizes and `toPage` the same. So sharing plan.ts with `drawCuts` hides no fault that the step brought in |
| The caller's side | the size is refused when it is wider than asked, of another page or turn, or not drawable; the plan is worked out from the size alone; number, size and form of each JPEG are checked; too many, too few, swapped or doubled are `corrupt` and the process is killed; nothing is decoded |
| Both sides plan from the same numbers | boxes and margins are clamped before they are sent, and clamping them again changes nothing |
| Memory in the reader | the canvas of the page and of each picture is released, also after an error |
| Stubs | `hiddenText` is always `'unknown'`, as the brief orders, and the type's comment says so |

## Limits judged:

**A correction, not a lower bar over the whole. On the four named scans turned by 90, the first measure alone is lower.**

*The old limit was wrong.* I took the raw drawing of the page and cut it at the right place in both ways: once at 85, and
through a JPEG of 92 and then 85. The encoding alone gives the builder's figures, pixels / 2 by 2: first band at 90 of
scan-04 5.76 / 1.83, scan-14 4.53 / 1.65, scan-11 4.49 / 1.64, scan-06 4.13 / 1.55. A right cut could not pass.

*For all other pictures it is strictly harder:* the limit of 4 stands and the second one is added, so nothing can pass
there that the old check caught.

*Wrong cuts I tried* on the four scans and text-01, upright and at 90: 2,135 comparisons of bands, wholes and two boxes that I
chose. They were moved by 0.25 to 8 pixels, scaled by 1 to 16 pixels, taken from another strip (84, 400, 812 rows away), or had their
last 3 to 50 % of rows from 1, 8 or 84 rows away.

- Of all wrong cuts moved by 1, 2 or 8 pixels the new check catches as many as the old one or more; the same for scaling by 2
  pixels or more, and for another strip.
- **Something does pass that the old check caught: 73 wrong cuts, all of the four scans at 90.** (77 were over the old
  limit and pass now; 4 of these are the right first bands.)
  - 36 are of first bands, where the old check failed the right cut too, so it told nothing.
  - 37 are of second bands, wholes and my boxes, where the right cut is at 2.1 to 3.3. Most are half a pixel, a scaling
    by 1 or 2 pixels, or a part of the rows. Four are a whole pixel: a box on scan-06 (up, down, sideways; 4.09 to 4.24 /
    2.34 to 2.39) and one on scan-11 (up; 4.61 / 2.43). My boxes are not places of values.
- On the pictures that the test really compares there is no such case. For the four scans at 90, with the test's own places
  and again with the first 20 values of each, every cut moved by 1, 2 or 8 pixels to any side is caught (84 of 84 and 288
  of 288 for each distance). The sentence in docs/DECISIONS.md, that no moved cut the old limit caught passes the new ones,
  is about those pictures and holds.
- The gap does not let a fault of the code through that shows on other pages: the same code cuts all 44 documents, and the
  other 40 and the four upright keep the 4. Of the kinds of wrong cut tried, moving, scaling and another strip each went over a limit
  on some picture of these five documents, moving by a quarter pixel included (3 of 55). What no picture showed is the last 3 % of the rows
  taken from one row away; the old check caught that only on the four bands it failed anyway.

The 6 could not simply be kept to the first bands: right cuts of values of scan-04 at 90 go to 4.29. I changed no limit, as
the brief demands.

## Q40.715:

**Whole enough to build on, and it can be built with `lookAtPage` and `hiddenGlyphs`, but not with these alone.** One gap is
open, and one promise is too wide as the spec words it.

1. **Open: letters that say they are blanks.** `hiddenGlyphs` skips every glyph whose text is only white space ("they say
   nothing"). That is right for reading, wrong for a picture: a font can draw letters and give a blank as their text. Tried: the
   word `Planted` in near-white (0.97), its letters mapped to a space or a no-break space. `lookAtPage` finds nothing hidden and
   nothing unsure, yet 6,216 values of the drawing differ, by at most 11 of 255. Built as written, the answer is `none`:
   against the target "0 pages with a trace of such text get `none`". Neither the spec nor the brief of TIMPURS01A names it.
2. **Count the glyphs, not the letters.** With a zero-width character as their text, `hidden` of `lookAtPage` is 0 while its
   map `why` names the glyphs. TIMPURS01A must go by the map and the set, not by the two numbers.
3. **"Never makes a page fail" cannot be held by the reader alone.** The clock and the memory mark end the process. It holds
   only as the brief of TIMPURS01A does it: the look comes after the last picture, and the caller answers `unknown` when
   the process ends there. The spec does not say so.
4. **What it means is D8 and no more.** Text just over D8's limits (2 points high, a little darker than near-white) counts as seen, so a
   page with it gets `none`. The spec says that it is about text objects only; it should also say "by the limits of D8".
5. **Errs to the safe side, at a price.** One operation with hidden and visible letters gives `some`; so does text used as a
   mask for what follows (mode 7), because without it the page looks different. Some honest pages will be held back.
6. **The rest is sound.** Two documents (read and drawn in different ways), and text in patterns, annotations, Type 3 glyphs and soft masks,
   are covered by the brief of TIMPURS01A. What a lie costs is told rightly and agrees with 15.4 of the design.

## Attack tests:

0521a5bb60 weakens nothing. The attack that ran into two shipped limits at about the same moment is now two attacks: one
keeps the shipped 5,000 ms and has twice the memory, the other keeps the shipped memory and has clocks of 60 s, so that only
the memory mark can give its answer `picture_too_large`. Both expected answers are exact, no case was removed, and the order in
hostile.test.ts only decides which runs first. What is no longer tried is this one page under both shipped limits at once; its answer
depended on the machine.

## Notes

1. For TIMPURS01A: points 1 and 2 of `Q40.715:`. A case with letters mapped to a blank belongs in `hidden:`; such a glyph that
   paints something should count as hidden or doubtful, or the page get `unknown`.
2. docs/ARCHITECTURE.md, "Reading documents", still says that `cutBands`, `wholeImage` and `cropPlace` cut the page. The file is not
   this step's; TIMPURS13 has it among its files.
3. The first lines of packages/intake-docs/test/jpeg.test.ts still call those three "what the caller decodes". Only a
   comment; the brief let no older test file change but the list of exports.

Not run: the full `pnpm verify`, as the brief says. The end of the builder's log was read: `verify: ok in 4218.7 s`, `exit 0`.
