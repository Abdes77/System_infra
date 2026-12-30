Three problems found and fixed, all in the tests: one medium, two low. The rules themselves are right; no expected figure was changed.

Two test files changed, so the full run was made again after the last change, as the gate note asks.

Verify: exit 0 in 1259 s

`node autobuild/steps/verify-proof.mjs check TADYS02 packages/server/test/advertising/funds/ledger.selftest.test.ts`: ok.

## Problems found and fixed

1. **Medium: the test "no property is empty" could not fail.** In `ledger.selftest.test.ts` it asked that each property be broken by at least one variant. The variant `a later booking of a day is spent again` writes spending above 0, which the ledger refuses while the history is being booked, so it broke all 14 properties whatever they assert. A property with an empty body would have passed.
   - The test now counts only failures of a property's own assertion.
   - Proof: with the assertion of rule 3 taken out (put back afterwards), the test fails and names rule 3.
   - None of the 14 properties was in fact empty: each one's own assertion catches at least one variant.
2. **Low: a fee on a `corrected` row was not tested.** Contract section 3 and the step's line in `docs/DECISIONS.md` forbid it; only `spent` and `adjusted` had a case. A ledger that accepts it passed everything. Added the case `refused: a fee on a correction` and the variant `a correction may carry a fee`.
3. **Low: "the `absorbed` row has no note" was recorded as a decision and not tested.** Every loss in the cases had no note, so a ledger that copies the note passed. Added the case `refund: its note is not repeated on what we absorbed` and the variant `the absorbed row repeats the note`.

Now 96 cases, 14 properties and 30 variants; 142 tests (the builder's report says 94, 14, 28 and 138).

## What was checked

- **By hand from Q41.503, without the reference:** 21 cases, all as written: the view of every kind; the payment after a hole; spending one cent over, without a payment, a second hole, and after new money; corrections up past the money, down by less, by the rest, by more, once more, and with new money there; the refund of spent money and its failure; the dispute won after a correction; the three steps of the outside refund in two parts; the figures of `state: before a refund`; the three limits (largest payment, spending and hole).
- **A second ledger**, written by me from contract section 3 in a scratch folder, passes every case and property, so they do not depend on how the reference works. Of 19 mistakes put into it, 17 were caught; the other two are problems 2 and 3, and are caught now.
- **Properties:** each premise read. Rule 7 uses only histories without `absorbed` and asserts that. `fc.assert` of `fast-check` 5.0.1 does return a promise; `runNow` reads the result from the plugin at once and throws when there is none.
- **Variants:** each fails for the reason in its name, none through an accidental `TypeError`.
- **`types.ts`** is contract section 3, without logic. `ledger.reference.ts` has 117 lines (at most 120).
- **`pins.mjs`:** one entry and its comment. `licences.mjs` and `pins.mjs`: exit 0.
- **Commands:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tsc` on the new test files with the options of `packages/server`: no error. The self-test file takes about 7 s with vitest's global setup, no case over 2 s.
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

Rule 14: nothing searched; `fast-check` is settled by the brief.

## For TADYS03, not a fault of this step

- The booking checks only `left` and `absorbed` against the safe integers. The sums of `received`, fee and tax can still pass the limit (for example MAX paid, MAX spent, MAX paid again); the contract does not say what the view does then, and no case fixes it.
