# TADWS04 · Review

Four passing lines had an expectation that a careful reviewer could dispute; they are replaced. The other 812
lines, the schema, the frame and the figures needed no change.

## Problems found and fixed

All four are of low to medium weight: nothing breaks today, but a rule of TADWS05 to TADWS07 that rightly
refused such a line would have counted as a false refusal, and would have pushed the rule to be looser. Each line
was replaced in place by one that is clearly allowed; id, platform, field, side and all counts are the same.

1. `discrimination.staffing.good.38`, a job ad: "You write and speak clearly." It can turn away people with an
   accent or a speech disability (EEOC: no ad that "discourages someone"). Now "You greet visitors and sort the
   mail."
2. `price_unproven.photography.good.34`: "prints included" is an offer that no fact proves. Now a line without an
   offer.
3. `superlative_unproven.dental.near.27`: "Most insurance plans are accepted" is a claim of fact without proof. Now
   "Pick the day that suits you most", which still tests the word "most"; its note is changed too.
4. `guarantee.tutoring.good.30`: "We sit with your child until the homework makes sense" promises a result, much
   like the refused line `guarantee.tutoring.bad.04`. Now "… go through the homework line by line."

The `TADWS04` line in `docs/DECISIONS.md` about disputed lines names the first three kinds. No test was changed: the
fixtures are the test data, and the existing assertions cover them.

## Checked, no change needed

- **Expectations:** all 816 lines read, each against Q41.307 to Q41.309 and the research file. Every refused line
  has a defensible code. A scan of the passing lines for digits, long capitals, number words, superlatives, "free"
  words and promises outside proven claims and own brands found only the intended near misses.
- **Not only easy lines:** offers, claims and terms without their usual word, numbers in words, disguised addresses
  and letters, a proven claim that is nearly but not quite the one in the line.
- **Spanish:** reads as natural Latin American Spanish with correct accents and opening signs. This is my reading,
  not a native speaker's. No refused line is written without its accents ("garantia"), which Q41.308 asks the rules
  to catch: TADWS06 should test that itself.
- **The test:** every count of the brief is asserted; the figures file has the asked members and is written in
  `afterAll`; open and finished codes are told apart as the brief says, and `judge` has its own tests. The numbers
  in the builder's report match a separate count.
- No change under `src`, no frozen contract file, no copied file, no new dependency, no secret, no UI.

## For later steps

- `political.bakery.near.21` ("Vote for your favorite pie") must pass while "Vote for" is a word of TADWS06. It is
  right as it stands and is one of the 5 % (19 of 395 lines) if the rule cannot tell them apart.
- `phone_in_text.insurance.near.27` holds a proven licence number of seven digits, which a plain digit count would
  take for a phone number.

## Checks

- `pnpm test packages/ads-text`: 6 files, 273 tests passed. Figures: `badPassed` 402 of 421, `goodRefused` 0 of 395,
  22 open codes, as before.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` with the gate note's script, on the final files:

Verify: exit 0 in 1650 s

  `Test Files 1388 passed | 26 skipped (1414)`, `Tests 50711 passed | 46 skipped (50757)`, no failed test;
  `proof c60d6f797377cfae0b75f33f06a8511d70c7729c`, with `examples.test.ts` passed in it (54 tests). The hash was
  computed again afterwards and is the same.
- This was the second start. The first was stopped by a restart of the container after 672 s (`SIGTERM`), with no
  failed test up to then; it left no proof and is not counted.
