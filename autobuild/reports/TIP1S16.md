STATUS: DONE

Verify: exit 0
Verify time: 2695 s

Rule 14: nothing generic, no search. The casing itself comes from the runtime (`toUpperCase`, `toLocaleUpperCase`, Unicode properties); the rest is this product's own small glue. No file was copied.

Words: every point was run against the code of TIP1S02 before anything was changed.
- **Held already:** every control sign and direction mark as `format`; `7`, `a` + U+0301 and Persian with U+200C as good; `ß`/`ŉ` with 38 and `ΐ` with 37 letters as good; `ß` gives `Ss`; `ilan` in `tr`, `tr-TR`, `TR`, `az`, `en` and for a refused tag; `ij` in `de`; an exact `zh-Hant-TW` and the base `zh`; both named cases of `finish nested:`; the kept places of the next `)` and `.`.
- **Changed:** `hasControlSign` is new, and a lone surrogate is refused; a form that shows nothing is `empty`; `long` counts the form with its capital too; Greek keeps its accent, Georgian stays small, Dutch `IJ`, the four digraph letters and title-case letters (`src/words/capital.ts`, new); tags are compared without case and lose one part at a time, and only 100 characters of the language are read; `$t(` + white space + `words:` is listed as unknown, and that white space is read once.

For TIP8: no name and no signature changed.
- A form with `wordFormFault(form) === null` has at most 40 characters in all ten forms, its capital ones too, in every language. Characters are code points: a letter outside the first plane counts 1 here but 2 in `.length`, so count a published text with `[...text].length`.
- `wordsIn` also lists `$t(` + white space + `words:...`, always with `known: false`; `resolveWords` leaves it as it is, while i18next in the browser would replace it. The rule "refuse at publishing every text with a use that is not `known`" covers it.
- `wordsFor` compares tags without case and drops one part at a time from the end (`zh-Hant-TW`, `zh-Hant`, `zh`); a key written exactly so wins, else the pack's first key that is equal without case. The order stays: the pack along these tags, the neutral word along these tags, the pack's English, the neutral English.
- `hasControlSign(text)` is in `src/words/define.ts` for this package only; `index.ts` does not export it.

## Done when

- **Both test files pass, nothing skipped, every label counted.** Check 4 of the plan: `78 tests passed, every label counted` (all `finish ...:` titles and all titles of TIP1S02 with their counts).
- **The package exports what it did before; the browser bundle builds.** Checks 5 and 6: exit 0, the bundle without a message. `src/index.ts` and `test/lists.test.ts` are untouched. Checks 7 (`hasControlSign`), 8 (the eleven cases) and 9 (the forbidden words) also exit 0.
- **The report has the lines `Words:` and `For TIP8:`.** Above.
- **`docs/DECISIONS.md` has the lines `- TIP1S16:`.** Seven, at the end of the section of track TIP1; no old line was edited.
- **`pnpm verify` exits 0.** One run, last line of `.tmp/tip1s16-verify.log`: `TIP1S16 verify exit 0`. Checks 1 to 3 (typecheck, lint, check) also passed on their own.

## Tests of TIP1S02 that were corrected

None was taken out. Changed:
- `define: the fault of a form`: white space alone (was `format`) and `$` (was good) are now `empty`, as the brief says.
- `total: every word and every form equals the plain way`: the second implementation follows the new rules for capitals and tags, written its own way; its random packs and languages have more tags and letters.
- `uses: known says what resolveWords replaces`: compares with "the text changed"; see the first deviation. The random pieces, which `resolve:` shares, now also hold white space and `$t( words:`.
- The counter of `linear:` also counts `charAt`, which reads the white space.

## Deviations

- "The text changed" alone cannot stand for `known` where one placeholder is inside another: `$t(words:$t(words:unit.one)` changes, but only its inner place does. For such a text the property says instead that the outer use is unknown and that everything before the inner one is left. For all others it is the comparison the brief asks for.
- The brief gives a refused tag the capital `Ilan`, and also says that the first part of the tag decides. For a refused tag that begins `tr-` the two differ; the first part decides (DECISIONS).
- A form longer than 10 characters, the longest name of a form, is unknown without a lookup, as TIP1S02 had it; the 40 of the brief is met with room.
- Where the brief and `docs/design/part-48.md` differ, the brief holds: D9 says a missing word falls back to the neutral one of the language and then to English; the pack's English stands before the neutral English, and the parts of a tag are tried one by one.

Skipped: none.

For the chain session: no failing test, no finding.
