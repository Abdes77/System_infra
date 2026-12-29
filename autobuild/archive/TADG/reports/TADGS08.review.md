No changes needed.

# TADGS08 · Review

No frozen contract file and no fixture was changed by the step, and none by this review.

## What was checked

- **Against the fixtures, section 6 (C1, C2, C7, C8, C11), OP1, OP6, OP14, OP15, OP18 and Q41.606, Q41.614, Q41.615.** Order and content of the operations,
  refusals and errors agree. A Demand Gen ad group always carries `optimizedTargetingEnabled: false`, and its exclusions are in the same atomic request.
- **An answer read as success when the ad was not made; a link failure that hides.** `failureOf` asks for a result or an own error for every operation sent.
  "There already" counts only on a link operation. An error without a place, or with a place nobody sent, is never passed over.
- **The landing address.** Parameters are cut as text and never written anew; only the first `?` before the first `#` counts. The marker must be in the
  suffix, where `findByMarker` looks for it.
- **A phone of another country.** A throwaway probe compared `callAsset` with the full metadata of `libphonenumber-js`: 28 chosen numbers (among them Italy and
  San Marino with their leading 0, Jersey, Guernsey, Isle of Man, Kazakhstan, Christmas Island, Jamaica) and 22,766 random valid numbers over all calling codes.
  No number got another country, and in the first run of the probe every accepted number read back as itself. The 1,600 random numbers refused all had a
  national prefix behind the country code, so they were not E.164.
- **Tests.** I broke the code in eight places, one at a time: "there already" on any operation, a missing result passed over, an error without a place passed
  over, no `partialFailure`, the failure ignored, the phone linked to the campaign, the last `?` instead of the first, an exclusion without `negative`. Each made
  tests fail; all were put back.
- **Scope, reuse, licences.** The files outside "Owns" are `src/vendor/words.json` (the track rules ask for it), `docs/DECISIONS.md` and the report. Nothing was
  copied and no dependency added. The two small near-copies named in the report are real and harmless.

## Noted, not changed

- Very low: `splitAddress` refuses spaces and line ends but not other control characters. One at the very end of an address (such as U+0001) is sent as written,
  while a browser cuts it off. No parameter and no marker is lost.

## Commands

- `pnpm test packages/ads-wire-google`: 21 files, 1875 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as the brief says.
