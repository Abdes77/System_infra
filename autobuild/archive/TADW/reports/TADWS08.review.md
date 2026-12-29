# TADWS08 review · Task row, feature key, input and prompt

The step does what the brief asks. One fault in the shortened business name was found and fixed. No frozen contract file changed,
nothing was copied and no dependency was added.

## Problem found and changed

1. **A business name cut at a word could end in the middle of a phrase (medium).** When `business.name` is only too long and no own brand is
   clean, `businessNameOf` gives its first words, and the ad shows them with no person approving. It gave "Quillmar Plumbing and" for
   "Quillmar Plumbing and Heating of Mesa", "Quillmar (Plumbing and" and `Quillmar "Plumbing`; the checker has no rule against these.
   `wordsBefore` in `packages/server/src/ai/ads-text/input.ts` now also drops a joining word at the end (English and Spanish, small letters
   only) and a bracket or quotation the cut leaves open. `input.test.ts` has nine new cases for it.
   The step had chosen on purpose to keep the joining word, and one test case expected "Quillmar Plumbing and". That expectation
   is now "Quillmar Plumbing", and a new line in `docs/DECISIONS.md` replaces the old choice.

## Checked, no change needed

- **Marker and request:** `<` and `>` are escaped over the whole JSON; the input is copied member by member, so no tenant id gets in; no tool;
  the limits hold no text of the input.
- **Cuts:** strings, lists, variants and surrogate pairs. The added limit of 15 lines per field of an earlier text is recorded.
- **Prompt against the checker:** read beside `style.json`, the length rules and the English word rules (the longest lists only in part).
  The sample lines it offers as good, and some like them, went through `checkAdText` on Google demand_gen, Meta and LinkedIn, plain and in
  the housing, employment and credit categories; eight plain Spanish lines on Google demand_gen. None broke a content rule. No model has read the prompt yet.
- **Types** against design 14.7; the task row; the feature key and its exclusion in both test helpers.
- **Tests:** they compare whole values and mock nothing they claim to prove.

## Commands

- `pnpm test packages/server/test/ai packages/api-contract/test/contract.test.ts`: 12 files, 324 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full run with the script of the gate note, once, on the final files:

Verify: exit 0 in 1652 s

`Test Files 1416 passed | 26 skipped (1442)`, `Tests 51739 passed | 46 skipped (51785)`, no failed test; `prompt.test.ts` passed.
Proof: `.tmp/tadw-proof/7dde8923551c357abd8e6b32324020cce0ccd975.json`.
