# Review of TWS7S02

No fault found in `packages/site/src/colors.ts`, the exports or the examples; none of them was changed. Two weak spots in the test file were fixed.

## Found and changed (`packages/site/test/colors.test.ts` only)

1. Minor, honest tests: of the "10,000 seeds" a third had no colour at all, so about 3,300 of them were the same seed, and each seed was tried in only one of light and dark. Now one seed has no colours, the other 9,999 have one or two, and every seed is tried in light and in dark.
2. Minor, missing test: nothing proved that `link` and `focus` keep the hue and move only in lightness. In all three examples both equal `main`, and a `link` that simply copied `text` would have passed the 10,000 seeds. Added a test with yellow on light and blue on dark: the hue stays, the minimum holds, and the result is less than 0.1 above it.

## Checked

- One-off run outside the repository: every seventh colour of the 16.7 million as `main`, without an accent, light and dark (4,793,492 sets). No weak pair, `main` always kept, every value `#rrggbb` in lower case. The lowest contrast of `onMain` and `onAccent` was 4.5826, as the brief predicts. Seeds with an accent were not part of this run; the test covers them.
- By reading: the halving is sound, since each channel rises with the lightness, and only rounded colours are judged. `contrast` and the reading of a seed check the type and the length before the pattern; the patterns are linear. No key from the data is looked up in an object.
- `SITE_COLOR_PAIRS` against the list in the brief, the four signatures, the purity rules of the track, the two lines in `docs/DECISIONS.md`. No file was copied and no frozen contract file changed.
- The step stayed inside its paths.

## Commands, after the changes

- `pnpm test packages/site/test/colors.test.ts`: 12 passed. `pnpm test packages/site`: 310 passed.
- `pnpm --filter @erp/site typecheck`: clean. `pnpm exec biome check` on the changed file: clean.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not repeated, as the brief allows when only `packages/site` changed. The builder's report gives exit 0 for it, before these test changes.
