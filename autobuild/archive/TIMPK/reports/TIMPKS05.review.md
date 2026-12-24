# TIMPKS05 · Review

## Problem found and corrected

1. **Medium, wrong field (H6).** The likeness of 0.85 was measured on the whole name only. In a name of several words that hides
   a different word whenever neither the dictionary nor the target knows that word. With the real dictionary these matched as `similar`:
   `Minimum order quantity` as `Maximum order quantity`, `Preferred supplier north` as `… south`, `Total annual revenue USD` as
   `… SEK`, `Address B` as `Address A`. H6 says that likeness is for misspellings, not for other words, and the brief asks for
   the stricter reading where it prevents a wrong field.
   - `packages/intake/src/headers.ts`: a word that differs from the word in its place must also be more than three quarters like
     it (`isMisspelling`). The 0.85 of the whole name, the known words, the digits and the scores are as before.
   - `packages/intake/test/headers.test.ts`: 5 tests added (the four pairs, both ways round, without and with the real dictionary;
     the limit itself). No earlier test was changed.
   - `docs/DECISIONS.md`: one line.
   - The price: a misspelt word of up to four letters, or two wrong letters in a word of up to eight, in a name of several
     words now stays open.

## Measured again (own throwaway script, O1 of TIMPKS09)

- KIMP2b interim, the same before and after the change: all tables right 58.8 %, wrong 3.8 % (14), type 62.2 %; held-out right 54 %,
  wrong 3.7 % (5), type 57.1 %. This confirms the builder's figures.
- Without the matches to `reference` fields: wrong 0 % for all tables and for the held-out ones. So the builder's cause (H3's
  `reference` line, settled by O7 in TIMPKS09) is right, and leaving the code as it is for that is correct.
- `rankTypes`, 500 columns against 50 targets of 200 fields with 5 labels, names of two words: 2.5 s before, 2.7 s after.

## Checked without a finding

- H1 to H5 and H7 to H10 against the code and their tests; `isContested` against its three cases; the cut-offs before `leven` and
  how `leven` 4.1.0 treats `maxDistance`; the signature and its hash.
- The deviations and the stricter readings in the builder's report (NFKD before lower case, likeness over all fields, fields
  another header means, rounded scores): each is sound and has its line in `docs/DECISIONS.md`.
- No stubs, no weakened tests, no secrets, nothing copied, no new dependency, no frozen contract file changed.

## Checks

All of the step's checks were run after the change and exit 0: typecheck, lint, check, `pnpm test packages/intake/`, the label checks
(`headers.test.ts` 98 tests, `signature.test.ts` 7), the browser bundle, the file list, the lines of the builder's report. The full
`pnpm verify` was not run again, as the brief tells the reviewer.
