STATUS: DONE

Verify: exit 0 (the step's own tests and the three `--only` runs; no whole `pnpm verify`, as the brief says).
Honest texts with a hit: 2 of 300.

`textIssues`, `listingTextIssues` and `hiddenNames` are in `packages/market/src/text.ts`, with `text-fold.ts`, `text-phone.ts` and `text-address.ts`.

## Done when

- **Table of cases** (`pnpm test packages/market/test/text.test.ts`): `Tests  119 passed (119)`. At least 12 cases for each of the five kinds (a test counts them). Each asserts kind, `at` and `length` against the text as given. It holds the brief's examples, `é` composed and decomposed in text, identifier and name, places after characters outside the basic plane, and full-width, Arabic-Indic and Devanagari digits.
- **Honest texts** (same run): `test/honest-texts.ts` has 100 English, 100 Swedish and 100 German descriptions, each 15 to 60 words, all different. They were written before the finder and none was changed for a hit. The run prints `honest texts with a hit: 2 of 300`. Both are the propeller part number `683-45941-00` (English and German outboard text), a telephone hit by the letter of the rule (10 digits).
- **Linear work** (same run): `"0 "`, `"+1-"`, `"a@"`, `"a."`, `"(at)"`, `"www."` and `"1/"` repeated all pass the limit of 20 times between 4,000 and 32,000 characters.
- **Surface, imports, size**: `surface.test.ts` 3 passed (names the new exports), `imports.test.ts` 37 passed, `size.test.ts` 1 passed (`@erp/market bundled: 15118 bytes of 40000`). `pnpm test packages/market`: 369 passed.
- **Checks**: `node tools/verify.mjs --only typecheck` exit 0; `--only lint` exit 0 (it prints warnings, none from a file of this step as `biome check packages/market` is clean); `--only check` exit 0.

## Choices

- Decided: hits of one kind at one place are given once; "kind" order is the order of `TextIssueKind`.
- Decided: a date is three digit groups joined by the same `.`, `/` or dash, year first or last; with the year last, day and month may be in either order.
- Decided: in a run of more than 15 digits a date is stepped over as a whole and a part stops before one; a group of three or more zeros alone does not begin a number. Both are needed for the brief's examples (`2023-01-02 0701234567`, `1 250 000 0701234567` give only the number).
- Decided: a stretch joined with at most 2 signs that begins with `+`, `00` or `0` and has 7 digits is also a hit, so `100 -- 070 12 34` style text does not hide a number behind a price. Telephone hits that overlap are given as one, and so are web hits.
- Decided: `+` may stand up to 3 separators before the first digit.
- Decided: `http` and `www.` are hits wherever they stand in a word; brackets of `(at)` and `(dot)` need not be a matching pair.
- Decided: control characters that are not white space are dropped before looking, like characters without width (`cleanText` removes them from a document too).

## For later tracks (text of the screen)

- Not promised: a number written in words, a postal address, any other name, lookalike letters of another script, and an identifier spread over two members of a document. The comment of `textIssues` says the same.
- Honest text can be marked: a long part number (the screen's advice "write a letter in front" lifts it) and a price of nine digits or more.

## Existing code

Not searched: the finder is this product's own rule (Q56.1808), and the brief rules out `libphonenumber-js` for its size. No dependency added.

Deviations: none.

Skipped: none.
