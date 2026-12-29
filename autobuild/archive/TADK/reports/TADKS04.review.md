# Review of TADKS04, `checkPlan`, rules

Read: the brief, Q41.104 to Q41.106, NOTES section 8, and the create, targeting and bid rules in the specs of the five wires. No wire is built yet, so the comparison is with the specs only.

## Found and mended

1. **Low to medium, correctness.** A text that shows nothing was not always blank: U+FE0F, U+3164 and U+2800 passed. So a place whose `city` held only such a character was accepted, while the rule for a blank place name exists because it could be read as the whole country. `VISIBLE` in `packages/ads/src/plan-rules.ts` now leaves out every `Default_Ignorable_Code_Point` and U+2800; this also holds for ad texts, names and keywords. Three new broken plans (`place_missing`, Meta).
2. **Low, agreement with a wire.** A lone skin tone (U+1F3FB to U+1F3FF) in a name at TikTok was accepted, and TikTok's wire refuses names with an emoji. Added to `EMOJI`. One new broken plan (skin tone, keycap) and one new valid plan (digits, `#`, `*`).

`docs/DECISIONS.md` has one line for both. No test was changed or removed; five were added.
Cases per code after this review: as in the build report, except `place_missing` 15 (was 12) and `text_length` 112 (was 111); 638 in all. I counted them from the test run.

## Worked out by hand and compared with the code

- 50.00 dollars at 157.123456789012 = 7,856.17 yen: 7,857. Same.
- 10.00 dollars at 0.306789 = 3.06789 dinar = 3,067.89 fils: 3,068. Same.
- Meta, 5.00 dollars at 0.30712 = 1,535.6 fils: 1,535 is refused. Same.
- 2027-01-10 plus 365 days = 2028-01-10: accepted; 2028-01-11 refused. Same.
- LinkedIn name: 60 euro signs are 180 bytes, accepted; 61 are 183, refused. Same.
- LinkedIn, `employment` with `job_function`: accepted; with `credit` or `housing` beside it: refused. Same.
- `performance_max` with 31 wide characters = 62 units and no shorter description: `text_length`. Same.

15 deliberate mistakes in `src/plan-rules.ts` (limits, bids, dates, ages, restricted radius, form account, address length, and both repairs): the tests caught all 15. The file was restored after each.

The changed line in `test/plan-shape.test.ts` is right: it now takes the problems with code `shape`, and compares the same thing.

## Not changed, for the track session

No row of Q41.105 covers these, so `checkPlan` accepts them:

- **Amounts TikTok cannot state exactly** (HUF, IDR, TWD): its wire refuses them (`amount_precision`, TADT spec). At Meta an amount that rounds down to 0 throws (Q41.710). So "accepted means not refused by the wire" does not fully hold for such currencies; the kernel has no table of the platforms' digits.
- **Microsoft, more than 100 places and excluded places together**: `setTargets` takes at most 100 criteria (Q41.814), a plan may have 100 of each. TADB2 must split them, or a rule is needed.
- **Amazon, an age or a gender**: accepted, because the row names Microsoft only and no Amazon spec exists. TADZ must refuse them or the row must name Amazon; otherwise the limit could be dropped unseen.
- The three points under "Not covered by a rule" in the build report are correctly described. In the third (Meta, a form and a phone in one ad), Q41.719 gives both a button and names no winner.

## Checks

Run on the final code: `pnpm test packages/ads/` (6 files, 1,093 tests, 2.1 s), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node autobuild/steps/tadk-checks.mjs exports TADKS04`. `check` was run again after the line in docs/DECISIONS.md. No full verify: TADK-common.md asks for none when only `packages/ads` and documents changed.

Checks: exit 0

Frozen contract files changed by the step: none. Files copied from elsewhere: none.
