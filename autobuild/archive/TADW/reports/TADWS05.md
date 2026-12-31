STATUS: DONE

# TADWS05 · The matcher, style rules and claims

Built in `packages/ads-text`: `src/match.ts`, `src/style.ts`, three checks added to the lists of `src/check.ts` (style,
words, duplicate), `src/rules/style.json` (29 rules), `src/rules/words.en.json` and `words.es.json` (802 and 875 words),
`src/data/acronyms.json`, and the tests `match.test.ts`, `style.test.ts`, `claims.test.ts`.

## Done when

- **`pnpm test packages/ads-text` passes**: `Test Files 9 passed (9)`, `Tests 438 passed (438)`.
  - Matcher (`match.test.ts`): borders, accents, apostrophes, NFKC with a longer and a shorter result, offsets into the
    line as given, words side by side, overlaps.
  - Each style check at `max` and one above on every platform that has the rule, and on `businessName`
    (`style.test.ts`). Schema test of the acronym list there too.
  - Rule files valid (`rules.test.ts`, unchanged).
  - `OPEN_CODES` no longer holds the eight codes the brief names. `superlative_unproven`, `price_unproven` and
    `number_unproven` stay in it until TADWS07 lifts proven claims and sees figures; the comment there says so.
  - `.tmp/ads-text-examples.json`: `badPassed` 220 of 421 (all of open codes), `goodRefused` 0 of 395, 14 open codes.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full `pnpm verify`**, run once with the gate note's script on the final files:

Verify: exit 0 in 1647 s

  `Test Files 1391 passed | 26 skipped (1417)`, `Tests 50876 passed | 46 skipped (50922)`, no failed test;
  `proof f452ff84f30f8478f55caf7a0642559a767ca31d`, with `match.test.ts` passed in it. The hash was computed again
  afterwards and is the same. This step skips no test.

## For the reviewer

- **The word lists were tuned on the examples.** The first draft was written before the example files were opened. It
  then let nine bad lines pass for want of a word or sign (one `guarantee`, four `money_claim`, three
  `superlative_unproven`, one `symbols`), and the rules were extended for them. So 0 bad lines passed says little
  about new wordings: of 64 bad lines I then wrote myself, 24 passed at first, and all but one were covered
  afterwards. Please try your own.
- **Known to pass**: "BUY NOW" (words of three capitals; Q41.307 says four). Figures ("20% off") are TADWS07's.
- **Good lines refused by the open codes: 15.** Four hold a proven claim or an own brand and pass once TADWS07 lifts
  them. The other eleven do not: "gluten-free", "sugar-free", "smoke-free", "fragrance-free", "drug-free", "feel free",
  "man's best friend", "Look your best", "top floor", "leading to", "Mil gracias". They use 11 of the 19 lines (5 %)
  allowed at TADWS07, so TADWS06 and TADWS07 have 8 left.
- **Time**: ordinary lines are instant; lines of 100,000 characters took 5 to 270 ms in a trial shortly before the final edits, the slowest with 50,000 emoji
  or 100,000 signs, each an issue of its own. TADWS12 asks for 200 ms.
- The Spanish words were written by the builder and read by no native speaker.
- Pages opened for this step are in the research file. Eight style rules and two groups of claim rules are `confirmed: false`, with the
  reason in their row; the two groups are `guarantee` and `superlative_unproven`.

## Corrected expectations:

None in the example set. Two changes in `test/check.test.ts`:

- Its lines break one structural rule each and are no good ad text (an emoji in a name, "xxxx" twice), so the helper
  `check` now keeps the structural codes only. The tests of a good text, of `not_supported`, of languages, of
  repeated calls and of random strings use all codes, and the random strings have 15 more pieces.
- The "good" Performance Max text had the same sentence as long headline and description, which `duplicate` rightly
  refuses. The long headline is now another sentence.

## Deviations:

- The matcher also takes the hyphens U+2010 and U+2011 as "-"; Q41.308 does not name them.
- Rules for `businessName` alone are marked by their id (`style.name.`), because the frozen `TextRule` has no member for
  a field.
- Claim words of one language are also looked for in texts of the other, except number words.
- `guarantee` and `money_claim` can never be lifted by a proven claim, except lasting warranties.
- `test/check.test.ts` is not named under "Owns"; it is changed as described above.

These and the other choices are in `docs/DECISIONS.md` (ten `TADWS05` lines).

Rule 14: no search, as the brief says; `String.normalize`, `Intl.Segmenter` and `\p{…}` patterns are used. No file was
copied and no dependency added. No UI was built or left out.

## Skipped:

None.
