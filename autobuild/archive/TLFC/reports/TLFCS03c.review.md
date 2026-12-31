One problem found and fixed, in `tools/finder/country-index.mjs`, with a test in `tools/finder/test/country-index.test.ts`.

1. **Low: a refused place was left half counted.** `add` counted a place in its square, and took its first categories into the list, before it found that a category was no text and threw.
   A caller that catches the error and goes on would get a `finish` that throws over the wrong thing, or, if the place was packed all the same, an index with one place fewer than its squares hold and a category nobody has.
   Now everything `add` refuses is refused before anything is added up. The new test ("a place without leaving anything of it in the sums") fails on the code as it was and passes now.

No existing case was changed or removed.

What was checked without a finding:

- **Two runs that differ.** Read for map order, first-seen spelling, ties and floating point: every list is sorted in `finish` by code point, middles are worked out in whole millionths, no locale, clock or random value is used.
  A scratch program packed 60 countries of 300 random places twice, the second time in another order: same keys and hashes. Names, regions, codes and categories were odd on purpose
  (decomposed and precomposed letters, lone surrogates, line breaks, quotes, `__proto__`, dotted and dotless i, empty, `null`).
- **Sums against a plain loop.** The same program compared country, regions, postal prefixes and cities (places, counts, squares) with a loop of its own over the unpacked squares: no difference. Middles and boxes were not in it; the step's own tests cover them.
- **`foldText`** (outside "Owns", explained in the builder's report and in `docs/DECISIONS.md`). For every code point between two letters, folding twice gives the same as folding once, and no fold has a line break, on which the key of a city relies.
- **Memory (by reading, not measured again).** Per place two numbers of 4 bytes; the rest grows with different names, and with entries times categories and squares.
- **Limits, parts and tests.** The index throws over 4 MiB, ranges are closed at a change of fold, `finish` compares places added with places packed. The tests assert real values and mock nothing.
- **Scope and licences.** No package added, the report names no copied file, no frozen contract file changed.

For later steps (nothing changed here):

- TLFCS08: a city on both sides of longitude 180 (Fiji, for one) has a wrong middle and a box around the globe, as the builder's report says. `box` as min and max cannot say it otherwise, so a `radiusKm` around such a city looks in the wrong place.
- TLFCS10: one id in two different squares is not noticed by `packSquare` or by the builder and counts twice; that step has to take an id once over the whole country.

Commands, after the last edit: `pnpm test tools/finder packages/server/test/finder` (7 files, 180 tests passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
The full verify was not run again after these edits, as the brief says (TLFCS17 does); the builder's log, from before them, ends with `VERIFY-END exit 0 in 1776 s`.
