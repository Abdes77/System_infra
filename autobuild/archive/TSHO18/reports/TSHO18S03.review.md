# Review of TSHO18S03 · Searching, matching, the fee, the terms and the lists

Verify: exit 0 (the step's own tests and the three `--only` runs; no whole `pnpm verify`, as the brief says).
Tests of `packages/market`: 11 files, 529 passed. Size printed by `size.test.ts`: `@erp/market bundled: 27406 bytes of 40000`.

No fault was found in `src` behaviour. The two changes are to the table of cases and to a test.

## Found and fixed

1. **Medium, a test that proved little.** `matches` is `whyMatch(...).length > 0`, so "`whyMatch` is empty exactly where `matches` is false" over 2,000 generated pairs held by construction.
   Besides, none of the 1,000 pairs whose wanted list came from a generated document fitted. The test stays as the brief asks for it, and beside it stands a new one:
   2,000 pairs from small sets of values, compared with the rule written a second time in the test, and with one reason for each thing named.
   Checked by breaking the rule in five ways (year edge, usage edge, measure, missing euro, same currency): the new test failed each time. `match.ts` is unchanged. (`packages/market/test/match.test.ts`)
2. **Low, gaps in the table that later runs against SQL.** With different currencies there was no case with the euro amount below the most (a rule with `=` for `<=` passed), and none
   where both euro amounts are null. Both are added. (`packages/market/src/match-cases.ts`)

## Checked, nothing to change

- `find.ts`: the units, one rounding with `BigInt`, null for an unknown unit or one of another measure, the order of `words` and its cut by code points.
- `match.ts`: every "Settled" line of Q56.1810, the order of the reasons. 100,000 pairs took 16 ms here.
- `match-cases.ts` is left out of a bundle that imports only `matches` (tried with esbuild), and so is the text of the terms.
- `fee.ts`: steps, the fixed part only above `from`, one rounding, least and most, each null; the three-part sums were worked out again by hand.
- `terms.ts`: both texts read against the eight points and the public text of the brief; nothing is promised beyond them. The text and its SHA-256 are unchanged.
- `lists.ts` against the brief, in order. No frozen contract file and no path under "Do not change" was changed by the step or by this review. No copied file.

## Seen and left

- Point 7 of the terms says "14 days after saying so" without naming what is said (that this side wants to end the agreement). These are the brief's own words; worth a look by the lawyer who confirms the draft.
