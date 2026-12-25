# Review of TAB6S01a

Every answer of the 72 texts and the 14 lists is what the rule says. I wrote a second check from the brief alone (linkifyjs 4.4.0 and libphonenumber-js 1.13.17, outside the repository). It gave no difference, before and after my changes, and the built-in words of both groups have no fault.

## Found and changed (all in packages/server/test/experiments/text-cases/cases.ts)

1. **Should: the rule had parts that no case held**, so TAB6S03a could leave them out and still pass. Added as further texts inside existing cases; the numbers stay 72 and 14, and each code is in as many cases as the builder's report says.
   - A mark read as the number `2026`: every such case was about links, none about amounts or telephone numbers. T62 now has `€{{workspace}}`, T60 has `0800 {{workspace}}`.
   - Links: `localhost:3000` (T49), `ftp://files` and `tel:112` (T50).
   - The look-alikes of a dot U+FE52 and U+06D4 (T52).
   - A telephone number in full-width digits (T61).
   - A currency code after the number, `49 SEK` (T63); `kr` before it, `kr 49` (T64).
   - Forbidden words: full-width letters in the text (W04), a digit beside the word (W06).
2. **Should: W14 stated a wrong rule.** It said "entries without a letter never occur"; the brief says that of entries that are empty after folding. Read literally, an entry such as `24/7` would never be found. The sentence is corrected and `24/7` is now in the case.

No frozen contract file and no path under "Do not change" was touched.

## Left as it is, for TAB6S03a and the track session

- The rule refuses some harmless sentences, and no case fixes it either way: `It ends on {{date}}. 100 teams stay` (read as `2026. 100`) and `1 000 000 records` (seven digits with spaces) are both telephone numbers by its letter. Changing that is a change of the brief's rule.
- The rule does not see a forbidden word written with a look-alike letter of another script (a Cyrillic `е` in `free`). It is not in the brief, so there is no case.
- `example.test` and other names under an ending that does not exist are no link for linkifyjs; no case covers them.

## Checked

- Golden mails: the command in the head of golden.ts writes the same bytes again (sha256 `d24af3f6…`); `packages/server/src/emails` does not differ from origin/main; one changed byte makes golden.test.ts fail (2 of 3 tests), then put back.
- The lines in docs/DECISIONS.md against the brief and TAB6-common.md: the nine differences, what a detector reads and does not look for, KTB13, the screen.
- `pnpm test packages/server/test/experiments/text-cases`: 2 files, 95 tests passed.
- `node autobuild/steps/tab6-checks.mjs phases`: lint, typecheck and check exit 0.
- `git status --short -- packages/*/src`: prints nothing.
- Not run: the full `pnpm verify`. TAB6-common.md tells a reviewer to run the step's commands and the phases; the next step's full run covers this change.
- Nothing was copied from elsewhere, so THIRD_PARTY.md needs no row.
