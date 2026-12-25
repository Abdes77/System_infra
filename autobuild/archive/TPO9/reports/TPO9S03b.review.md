# Review of TPO9S03b: Fitting pictures and videos

## Problems found and changed

1. **Low, behaviour** (`packages/posts/src/files.ts`): a video whose width, height or bytes were no positive whole number was `too_small` before its format and codec were looked at. The brief asks for the first problem in the order `format`, `codec`, `too_large`, `too_small`. An `avi` whose size could not be read was therefore called too small. The check of the size now stands after `codec`. Test: "names the format, not the size, of a video whose size could not be read". One line added to `docs/DECISIONS.md`.
2. **Medium, tests** (`packages/posts/test/files.test.ts`): the property tests of `shapesFor` used pictures only, so definitions 12 and 14 were not proven for videos. Added, for each of the seven networks: a video has no problem exactly when all numbers of the rules hold.
3. **Low, tests**: the `partsOf` properties returned early on null and did not hold "the fewest parts" or "the largest multiple of `step`". They now compare the number and size of the parts, and null, with a search by trying each number of parts.
4. **Low, tests**: some neighbours were not next to the limit. `ratio` now has 605 and 610 (refused) beside 606 and 609 (taken) at a height of 1,080; `parts` has 6,291,457 beside 6,291,456.
5. **Low, tests**: "the first of several problems" checked `format` only. It now goes through all eight problems of a video in their order.

No test was removed or loosened.

## Checked, no change needed

- The shape of a picture against the brief, points 1 to 4 and 6: exactly 15 %, wishes, nothing to cut, never enlarged, exact proportions after rounding, `oneRatio`, `too_many`, a mixture.
- A separate trial outside the repository: 300,000 random pairs of pictures at each of the five networks that take pictures. No picture with both sides of 500 pixels or more was refused, except at Google Business: `too_many` (it takes one) and `too_small` (a very flat picture whose finished side is under 250, as point 4 says). Rounding stretched a picture by more than 1.5 pixels in 5 of the 1,500,000 pairs, by less than 2 in those looked at. One wished ground came out with nothing of the ground visible, because the difference was under a pixel. Both left as they are.
- `partsOf` with `in_last`: 200,000 random cases against a plain search, no difference.
- `src` stays pure; exports are exactly `partsOf` and `shapesFor`; no stub, no copied file, no new dependency, no secret.
- No frozen contract file was changed by the step or by this review.

## Commands

- `node autobuild/steps/tpo9-checks.mjs step TPO9S03b`: `tpo9 step TPO9S03b: ok`
- `npx vitest run packages/posts`: 8 files, 516 tests passed. Package tests: 3.0 s
- `pnpm verify`: exit 0 in 2,034.7 s; 1,928 files passed and 28 skipped, 79,289 tests passed and 51 skipped. It includes typecheck, lint and check. An earlier run was stopped by the reviewer's own limit of 590 s and is not counted. The run took about 34 minutes, not the four the rules name.
