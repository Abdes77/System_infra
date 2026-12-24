# TPO9S03b: Fitting pictures and videos

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S03b` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

Every picture and video knows what has to be made of it for a channel, or why it cannot go there.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md` (rules 10 to 14)
- `docs/design/part-58.md` lines 306 to 307 ("Size and time") and 340 to 342 (7.5, first paragraph)
- `packages/posts/src/{rules,doc,limits,index}.ts`, `formOf` in `src/text.ts`

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S03b: `.

## Interfaces

`src/files.ts`:

- `partsOf(bytes, parts: PartRules | null): { from: number; to: number }[] | null`; null when it cannot be divided; without rules one part. `own`: parts of the largest multiple of `step` not above `most`, the last smaller. `in_last`: one part when `bytes` is at most `most`; else the fewest equal parts of `floor(bytes / n)`, at least `least`, whose last, with the rest, is at most `most`.
- `shapesFor(media, rules, wishes?: ShapeWishes): Shape[]`, one for each file in its order, no exception for any number.

## The shape of a picture

1. Wanted proportions: the picture's own, moved to the nearest end of `ratioFrom` to `ratioTo`; with `oneRatio` those of the first picture for all. No numbers: its own.
2. To get there one side is cut evenly at both ends. Lost share at most 15 % (`lost * 100 <= 15 * side`, exactly 15 % included): `crop`. More: `ground`, the whole picture in the middle of a larger plain field. A wish decides instead of the 15 %. Nothing to cut: `as_is`, whatever is wished.
3. Then only made smaller, never larger: at most `maxWidth`, `maxPixels` and `OUR_LIMITS.pictureSide`. Rounding never leaves the allowed proportions (definition 11 is exact): check the finished whole numbers and move by a pixel if needed. With `oneRatio` all pictures of a post get finished sizes that agree by definition 13.
4. `too_small` when the finished file is under `minWidth` or `minHeight`. `maxBytes` is the smaller of the rules' and `OUR_LIMITS.pictureBytes`; `minBytes` from the rules, else 0. A picture has no problem `format`: it is made anew as JPEG.
5. A video is not changed: `as_is`, or the first problem of `format`, `codec`, `too_large` (smaller of the rules' and `OUR_LIMITS.videoBytes`), `too_small`, `ratio` (definition 12), `too_short`, `too_long`, `parts`. An unknown length where the rules have one is `format`.
6. `kind` for a file the network does not take, a mixture, a second video (all files of that post); `too_many` from the first above `max`. A size that is no positive whole number: `too_small`.

`docs/DECISIONS.md`: exactly 15 % is still cut; no enlargement; the longest side of 2,048 pixels.

## Done when

- `test/files.test.ts` has: `partsOf` for TikTok with 1; 4,999,999; 6,291,456 (1 part); 6,291,457 and 9,999,999 (null); 10,000,000 and 12,582,912 (2); 12,582,913 (null); 15,000,000 (3); by `fast-check` the parts cover the file without a gap or overlap for all three kinds of rules and obey `least`, `most`, `step`.
- `shapesFor` by `fast-check` over all seven rules, sides 1 to 20,000 and rows of 1 to 12: every shape without a problem obeys definitions 11 to 14 on its finished whole numbers, and `from` lies inside the original; 800 × 1,176 is cut and 800 × 1,177 set on a ground at Instagram; both wishes; every `ShapeProblem` at least once, with its neighbour just inside.
- The gate's commands exit 0.

## Out of scope

Making the pictures (TPO2), judging a post (TPO9S06b).
