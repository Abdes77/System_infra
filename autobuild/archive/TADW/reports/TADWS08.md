STATUS: DONE

# TADWS08 · Task row, feature key, input and prompt

## Done when

1. **`pnpm test packages/server/test/ai packages/api-contract/test/contract.test.ts` passes.**
   `Test Files 12 passed (12)`, `Tests 315 passed (315)`. The new tests are `packages/server/test/ai/ads-text/prompt.test.ts` (37)
   and `input.test.ts` (34), with their brief in `support.ts`. They show:
   - **Marker:** `</brief>`, `<brief>` and `<repair 1>` planted in every string of the input, also in those of a fixed type (platform,
     goal, verdict): the message holds one pair of markers, and the JSON inside reads back unchanged.
   - **Cuts:** every string at 2,000 and at a surrogate pair on that border; 100 keywords, claims, brands and other brands;
     10 earlier texts; 1 to 3 variants; the caller's object unchanged.
   - **System text:** the same for two tenants' inputs, with none of their words; each sentence Q41.311 asks for is there.
   - **`businessNameOf`:** a clean name, one too long, with a phone number, an address, a platform's name, an emoji, another brand,
     empty and blank, with and without a clean brand; the cut at a word, by the platform's count, checked again; a forbidden brand
     beyond the hundredth.
   - **Request:** the whole user message compared with its literal text (fixed text, limits, the input as JSON); one limit line for
     each length rule of the seven platform and kind pairs; no tool; a tenant id or account id on the caller's object does not get in.
   - **`advertising.text` off:** in no plan made by `seedTenant` (a new plan) or `ensureStandardPlan`.
2. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** exit 0 each. The last typecheck answered from the
   cache (0.6 s); lint took 4.2 s, check 92.6 s.
3. **The full `pnpm verify`**, with the script of the gate note, once, on the final files:

Verify: exit 0 in 1613 s

`Test Files 1416 passed | 26 skipped (1442)`, `Tests 51730 passed | 46 skipped (51776)`, no failed test; `prompt.test.ts` passed.
Proof: `.tmp/tadw-proof/0ce62c01138dac2e55a40202847e34c1383a99bb.json`; the hash computed again after the run is the same.

## What the next steps need to know

- `firstRequest(input)` and `adsTextUserMessage(input)` bound the input themselves; the caller need not.
- Give `businessNameOf` and `checkAdText` the caller's own input, not the bounded one.
- The prompt has been read by no model yet. Whether 95 % pass at the first try shows in TADWS09a and later. I ran the sample lines
  the prompt offers as good through `checkAdText` on Google demand_gen and Meta feed: all pass. Of the words it forbids, a few pass
  the checker ("sale", "save", "satisfaction", "ahorra"): there the prompt is stricter on purpose.

Deviations:
- `packages/api-contract/test/contract.test.ts` is changed as the brief says (list and title of the feature key test). The spec's table
  of shared files does not name it; it is no frozen contract.
- `ADS_TEXT_INPUT_LIMITS` has one limit more than the brief: 15 lines in each field of an earlier text. Without it the request had no
  upper bound. No platform takes more than 15.
- The surrogate cut is written again in `input.ts`: the one in `src/knowledge/model.ts` is not exported, and that file is frozen here.
- The other choices are the `TADWS08` lines in `docs/DECISIONS.md`.

Skipped: none. The step has no live check.

Existing code (rule 14): nothing generic was needed, so nothing was searched for or copied. Zod and `@erp/ads-text` were already there.

Screens left out (rule 16): none.
