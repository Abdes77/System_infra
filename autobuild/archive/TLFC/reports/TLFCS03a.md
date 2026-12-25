STATUS: DONE

Verify: exit 0
1584 seconds (`.tmp/tlfc/verify-TLFCS03a.log`: `VERIFY-END exit 0 in 1584 s`), one run, every file final before it.
In it: `Test Files 1580 passed | 26 skipped`, `Tests 62357 passed | 48 skipped`.

## What was built

- `packages/server/src/finder/catalogue/format.ts`: the 14 types of the contract, the 4 constants, the 5 key functions, `foldText`, `foldPostal`, `compareText`.
- `packages/server/test/finder/catalogue/format.test.ts`: 51 tests.
- Three lines in `docs/DECISIONS.md`.

## Done when

`pnpm test packages/server/test/finder`: `Test Files 2 passed (2)`, `Tests 63 passed (63)`.

1. **Types and constants equal the contract.** The test holds the brief's contract as text and compares every exported type with it, member for member and in order,
   comments and layout aside; a type in the file that the comparison does not see fails it too. Tried once: `postalParts` made optional gives a red test. The constants are compared as numbers.
2. **`foldPostal`.** `111 22` and `11122` give `11122`, `E1 6AN` gives `e1 6an`, `E16 4AA` `e16 4aa`, `M5V 2T6` `m5v 2t6`, `94105-1234` `941051234`, an empty one is empty;
   the first 3 characters of the two British codes differ (`e1 ` and `e16`).
3. **`foldText` and `compareText`.** Swedish, Norwegian, Finnish and French names, some Irish, British and American; the four Unicode normal forms of a name fold alike;
   folding twice equals folding once for every character below U+20000. `compareText` is compared with a plain loop over code points on all pairs of 259 texts, halves of surrogate pairs included.
4. **Key functions.** Each refuses `..`, slashes, lower-case countries, wrong releases, a line break at the end, and values that are no text (`undefined`, a list);
   the three part functions refuse 0, negative numbers, fractions, NaN, infinity and `'1'`; `squareFileKey` refuses names that are no tile.
5. **Phases and verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify: exit 0 (above).

## Notes

- The brief says "the square the form below" but does not give the form. It is taken from TLFCS03b: `<z>-<x>-<y>`, with `-1`, `-2`, ... for parts.
  Beyond the form, the zoom must be 8 to 14, the tile must exist at that zoom, and numbers have no leading zeros.
- `œ` stays `œ`: it is no letter with a mark, and the brief's list of exceptions names only `ø æ å ä ö`. A French or Canadian place written `Œ...` in the data is therefore not found by `Oe...`
  (nor `đ`, `ł`, `ß` by plain letters). If that is wanted, it is one line in `foldText`, to be added before the first import, because the index holds folded names.
- The ASCII signs `$+<=>^|~` and the backtick count as punctuation; Unicode calls them symbols.
- The locale plays no part in the folding. `normalize`, `toLowerCase` and `\p{P}` come from the Unicode version of Node, so a character first assigned in a later Unicode version could fold differently between two Node versions.
  This was reasoned, not run: only Node 22.24.0 was at hand.
- Rules 14 and 15: looked at in the repository were `comparable` of `@erp/knowledge` (keeps `ø` and `æ`) and `compareText` of `@erp/ads-signals` (code units, not a dependency of the server).
  Neither fits; the idea of fixed ranges for marks follows the first. The npm registry was not searched: the rules of folding are this format's own. No package was added and no file copied.
- The contract test compares text because the main entry of the installed TypeScript 7 has no `createSourceFile`; its other entries were not tried.
  `packages/server/tsconfig.json` includes only `src`, so a comparison of types in the test file would not be checked by the typecheck phase.

Deviations: none in names, members or values. Comments that stood at the end of a line in the brief stand above their member.

Skipped: none.
