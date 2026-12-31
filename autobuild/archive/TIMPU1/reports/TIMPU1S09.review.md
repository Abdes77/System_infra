# Review of TIMPU1S09 · Pictures: drawing pages, bands, crops, turning

Four faults in the product code were found and repaired. Each has a case in `packages/intake-docs/test/pictures.test.ts`; with the repairs taken out, those cases fail.

## Repaired

1. **Medium: a scan with calibrated colours ended with `time`** (the builder's deviation 1; the brief says never `time`). pdf.js takes `[/CalRGB ...]` pixel by pixel. An A4 JPEG at 600 dots an inch was ended after 5.1 s, one at 300 dots took 2.9 s of the 5 s allowed. For drawing, such colours are now read as plain RGB, by a change of the same length in the copy of the file. Measured by hand: 0.76 s and 0.55 s, start of the process included, and the picture compared with `pdftoppm` looks the same. The test case is small, for the sake of time: it proves the plain colours, not the 0.76 s. (`pdf-pictures.ts`, `page.ts`)
2. **Medium: a progressive JPEG that is cut off was taken as whole.** It has every row after its first pass, only blurred, so the check of the last row let it through: a photo cut at 30 % was drawn with blurred lines, and digits in it could be misread. Now it is `corrupt`, as the step's own rule for cut photos says. (`picture.ts`; fixture `progressive.jpg`, 1 kB, made by `make-pictures.py`; the other fixtures came out of the script unchanged)
3. **Medium: crops held the caller's memory.** `cutBands`, `wholeImage` and `cropPlace` left the decoded page to the garbage collector, 10 MB each time for A4. 120 crops one after another took the process up to 951 MB; now it stays at 230. (`bands.ts`, `canvas.ts`)
4. **Low: white bands without a word.** A page JPEG with a right header that is cut off behind it gave bands of white paper. Now the three functions throw `corrupt`. (`bands.ts`)

`docs/DECISIONS.md` has three new lines for these. The older line of this step that says a CalRGB JPEG ends with `time` is overtaken by the first of them.

## Open, not repaired

- A CalRGB colour space named in a packed part of the PDF (an object stream) is not found by repair 1. At 600 dots an inch it still ends with `time`.
- Pictures near `maxMemory` stay as the builder's table gives them: a one-bit mask at 600 dots took 497 of 512 MB there. I drew such a page, and a scan in layers (JPEG with a 600-dot mask over it) twice, and all came out; I did not measure their memory again.
- `readDocument` does not use repair 1, so the builder's note for TIMPU1S10 and S11 on CalRGB pages (`page_unread`) still holds.
- `pictures.test.ts` is at the edge of its 7 s: whole runs of it alone took 7.1 to 7.9 s with about 0.3 s of start, against 7.2 s for the run with `shapes.test.ts` before my changes. The time of this machine varies by about a second between runs.

## Checked

- 30 PDFs made for this review, drawn with `drawPage` and compared with `pdftoppm`: grey, inverted, CMYK, indexed, ICC and CalGray pictures, a picture with a mask and with a soft mask, JPEGs with turn marks inside a PDF, inline pictures in groups, a tiling pattern, a Type 3 font, standard fonts, transparency, thin lines at 600 dots an inch as JPEG, one bit, mask and Flate. All were drawn and none had a missing or misplaced part. ZapfDingbats could not be compared, because `pdftoppm` has no such font here.
- Photos as CMYK and grey JPEG, GIF, WebP and PNG with a palette are drawn in the right size.
- The code against 10.1, D4, D5 and the brief: signatures, limits checked before a canvas or a decoding, the codes, `RangeError`, the names exported, nothing outside of "Owns" changed. No frozen contract file changed, nothing copied, no dependency added, so no row in `THIRD_PARTY.md`.

## Commands

- `timpu1-checks.mjs guard`: `nothing out of bounds`; `tests`: `Test time: 60.2 s of 100 s for 16 files` (47.9 s in the run before); `report`: complete
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`. The first typecheck failed on a line of mine; I corrected it and ran all three, `guard` and `tests` again.
- `pictures.test.ts` and `shapes.test.ts`: `Tests 55 passed (55)`
- The full `pnpm verify` was not run: only `packages/intake-docs` and `docs/` changed (gate note).

One slip of mine: a scratch script ran in the repository root and wrote about 100 files there (`gen.py`, `*.pdf`, `*.jpg` and the like). None replaced an existing file. I moved them all out again, and `git status` shows only the files of this review and `autobuild/state.json`, which was changed before I began.
