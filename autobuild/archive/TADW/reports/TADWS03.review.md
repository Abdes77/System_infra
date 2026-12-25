# TADWS03 · Review

One fault found and fixed, with tests. The frame, the order, the offsets and the counting are right.

## Problem found and fixed

1. **Medium, false refusal.** `control_character` was given for U+FE0F after an emoji that is shown as an emoji
   by itself: a star `2B50 FE0F`, a coffee cup `2615 FE0F`, a lightning bolt `26A1 FE0F`, a thumb `1F44D FE0F`.
   Keyboards write them so, and the brief allows variation selectors inside one valid emoji. Because an `error`
   is never sent, an ordinary feed text with such a star was refused. The builder's report named the behaviour
   as a point of judgement.
   - `packages/ads-text/src/hidden.ts`: one such selector is part of the emoji. A second selector, a selector
     followed by a joiner, and a selector on half a flag are still errors.
   - `packages/ads-text/test/check.test.ts`: two cases that pass, three that are refused. No test was loosened.
   - `docs/DECISIONS.md`: the `TADWS03` line on valid emoji says so.

## Checked, no change needed

- Every row of the table of Q41.306 against code and tests: codes, severity, offsets, `params`, `ruleId`; order
  by field, index, `from`, code, `ruleId`; the single `not_supported` issue, after which nothing else runs.
- Counting: all cases of Q41.305; every code point with the property `Emoji` above ASCII counts 2.
- `CHECKED_LANGUAGES` is frozen; language tags are read by their first subtag.
- The lists `LINE_CHECKS` and `TEXT_CHECKS` take new checks without a change of the frame. `types.ts` and
  `src/rules/**` are untouched. `src/hidden.ts` and the exported `FIELD_ORDER` are reasonable deviations.
- No secret, no copied file, no new dependency, no frozen contract file changed, no UI.

## For later steps

- TADWS12: 100,000 characters took up to 193 ms in a one-off run here (a man emoji and a joiner repeated),
  close to the limit of 200 ms. The fix above did not make it slower.

## Checks

- `pnpm test packages/ads-text`: 5 files, 219 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` with the gate note's script, on the final files:

Verify: exit 0 in 1386 s

  `Test Files 1387 passed | 26 skipped (1413)`, `Tests 50657 passed | 46 skipped (50703)`, no failed test;
  `proof fe142c2320910755d4fdd0dc8de56770a0fc69de`, with `check.test.ts` passed in it. A first start was cut off
  after 195 s by a restart of the container (SIGTERM, no failed test until then); the whole script was run again.
