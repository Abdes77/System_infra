STATUS: DONE

Built `packages/site/src/colors.ts`: `designFrom`, `contrast`, `SITE_COLOR_PAIRS`, `weakPairs`, exported by name from `src/index.ts`. The three examples carry the frozen output of `designFrom` (the restaurant is dark).

Verify: exit 0 in 1244 s

(Full `pnpm verify`, one run, in the background: 1583 test files passed, 26 skipped; 62569 tests passed, 48 skipped.)

## Done when

- `pnpm test packages/site/test/colors.test.ts`: 1 file, 11 tests passed. It covers `contrast` 21, 4.54, symmetry, 1 for equal colours and 1 for the hostile strings, 1 MB of `#` included.
- 10,000 seeds from a fixed start (mulberry32), light and dark, with no, one or two colours: test "gives a readable set for 10,000 seeds" passes (`weakPairs` empty, `siteColorsSchema` accepts, `main` and `accent` kept).
- Corners (black, white, mid grey, `#ffff00`, `#0000ff`, `#777777`, `#767676`, equal main and accent, light and dark): test "gives a readable set in the corners" passes.
- Hostile seeds give the same set as `null`: test "treats a hostile seed as none" passes.
- `main` of the result equals the seed (lower case) for every valid seed: checked inside the 10,000-seed and corner tests; other spellings in "accepts the short and the long spelling".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` (the lint warnings and infos printed are not errors); `Verify:` line above.
- Also run: `pnpm --filter @erp/site typecheck` (clean), `pnpm exec biome check --write packages/site` (one info remains in `test/limits.test.ts`, not changed by this step), `pnpm test packages/site` (309 passed).

Existing code (rule 14): no search and no package, as the brief says; the WCAG formula is the published one, written in `@erp/site` because it may not import the builder.

Files other tracks also edit: `docs/DECISIONS.md` (two lines at the end).

Deviations: none. Choices the brief left open are in `docs/DECISIONS.md` (the neutral blue, the hue turn, the grey tint, the halving also for `text`, `muted`, `line`).

Skipped: none.
