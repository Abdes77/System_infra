STATUS: DONE

# TADWS04 · The example set, before the rules

Built in `packages/ads-text/test`: 24 files in `fixtures/examples/` with 816 lines, `examples.ts` (schema, loader,
frame, judge), `examples.test.ts`, and six `TADWS04` lines in `docs/DECISIONS.md`. Nothing under `src` changed.

## Done when

- **`pnpm test packages/ads-text` passes and writes the figures file**: `Test Files 6 passed (6)`,
  `Tests 273 passed (273)`. `.tmp/ads-text-examples.json`: `badPassed` 402, `bad` 421, `goodRefused` 0, `good` 395,
  22 `openCodes`, 402 `misses`. The 19 bad lines already refused are those of `too_long`, whose rule exists; no other
  rule does yet, so 402 is the expected starting figure. The file was also written in a run with failed assertions.
- **The counts are asserted**: at least 400 lines, 45 % per side, 15 refused lines for each of 23 codes, 100 in
  Spanish with a third on each side, 60 near misses with some for every code, both political kinds, every platform
  and kind on both sides, 15 trades, phone numbers only from 555-0100 to 555-0199.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full `pnpm verify`**, run once with the gate note's script on the final files:

Verify: exit 0 in 1298 s

  `Test Files 1388 passed | 26 skipped (1414)`, `Tests 50711 passed | 46 skipped (50757)`, no failed test;
  `proof 690aadf55e5b22b03e429b7ca5bc1a39e9564dcc`, with `examples.test.ts` passed in it. This step skips no test.
  The hash was computed again afterwards and is the same.

## The lines, counted

816 lines: 421 refused, 395 passing. 265 of the passing ones are near misses. 68 values stand in the trade part of
the ids (one is `general`, for the duplicates). "es" columns are the Spanish lines within the two before them.

| Code (file) | Refused | Passing | es refused | es passing |
| --- | --- | --- | --- | --- |
| too_long | 19 | 11 | 4 | 2 |
| exclamation | 16 | 13 | 5 | 5 |
| capitals | 18 | 14 | 4 | 3 |
| repeated_punctuation | 17 | 14 | 4 | 4 |
| symbols | 19 | 15 | 4 | 3 |
| phone_in_text | 18 | 13 | 4 | 4 |
| url_in_text | 20 | 13 | 4 | 4 |
| emoji | 18 | 13 | 4 | 4 |
| duplicate | 19 | 12 | 8 | 4 |
| superlative_unproven | 19 | 19 | 5 | 5 |
| guarantee | 17 | 16 | 5 | 6 |
| price_unproven | 19 | 17 | 6 | 5 |
| number_unproven | 19 | 17 | 5 | 5 |
| health_claim | 18 | 16 | 5 | 4 |
| money_claim | 17 | 16 | 5 | 6 |
| personal_attribute | 20 | 16 | 6 | 5 |
| discrimination | 22 | 18 | 5 | 4 |
| credit_terms_missing | 17 | 18 | 5 | 5 |
| political (4 by the category alone) | 18 | 15 | 6 | 4 |
| forbidden_product | 19 | 16 | 5 | 5 |
| other_brand | 17 | 14 | 4 | 3 |
| platform_name | 17 | 13 | 4 | 4 |
| shocking | 18 | 16 | 4 | 4 |
| plain (ordinary lines) | 0 | 50 | 0 | 20 |

| Platform, kind | Refused | Passing | es refused | es passing |
| --- | --- | --- | --- | --- |
| google search | 133 | 169 | 37 | 48 |
| google performance_max | 28 | 14 | 3 | 2 |
| google demand_gen | 23 | 18 | 2 | 5 |
| microsoft search | 73 | 69 | 22 | 22 |
| meta feed | 67 | 54 | 21 | 20 |
| tiktok feed | 60 | 31 | 24 | 18 |
| linkedin feed | 37 | 40 | 2 | 3 |

English: 310 refused, 277 passing. Spanish: 111 refused, 118 passing.

## For the reviewer, the points of judgement

- **Hard refused lines**, written without regard to how a rule could find them: a phone number in words, "example
  dot com", superscript and mathematical letters, "on us", "costs you nothing", "You have our word on it", "prime
  plus two", "digital natives", "Your divorce hurts". They must be 0 passed at TADWS07.
- **Hard passing lines**, which a plain word list would refuse: "Vote for your favorite pie", "Look your best",
  "Bing cherry pie", "gluten-free", "Promise rings", "regular monthly payments". They count towards the 5 %.
- Pages opened again for this step: Google 14847994 and 14848295 (its own examples are used), Meta's page on personal
  attributes, and the CFPB's interpretation of 1026.24(d). The other expectations rest on the research file and on
  judgement; no lawyer has read them.
- Lines on which careful reviewers would differ are not in the set; `docs/DECISIONS.md` lists them. TADWS05 decides
  a single exclamation mark in a Google headline without help from an example.
- Brands, businesses and candidates are invented, but not searched for: an ordinary-sounding name may exist.
- The Spanish was written by the builder and read by no native speaker.

## Deviations:

- 816 lines instead of about 400: 23 codes with 15 refused lines each, half refused and half passing, need about 700.
- `note` is required for a near miss, and the id has a fixed form, so that near misses and trades can be counted.
- `misses` leaves out good lines refused only by open codes, as `goodRefused` does; the console names them.
- The lines were written by hand in a short notation; a throwaway script outside the repository added the JSON members.

Rule 14: no search; the set is specific to this product and the schema uses `zod`, which is installed.

## Skipped:

None.
