STATUS: DONE

Step TPO9S03b "Fitting pictures and videos". New: `packages/posts/src/files.ts` (`partsOf`, `shapesFor`), `packages/posts/test/files.test.ts` (54 tests); exports added to `src/index.ts` and `test/surface.test.ts`; lines in `docs/DECISIONS.md`.

Done when:
- `partsOf` for TikTok at the nine sizes (1, 1, 1, null, null, 2, 2, null, 3), and by fast-check no gap or overlap, `least`, `most`, `step` for all kinds of rules: `npx vitest run packages/posts` -> "Test Files 8 passed (8), Tests 508 passed (508)".
- `shapesFor` by fast-check over all seven rules (sides 1 to 20,000, rows of 1 to 12): definitions 11 to 14 on the finished numbers, `from` inside the original; 800 x 1,176 cut and 800 x 1,177 on a ground at Instagram; both wishes; every `ShapeProblem` with its neighbour just inside: same run.
- Gate: `node autobuild/steps/tpo9-checks.mjs step TPO9S03b` -> "tpo9 step TPO9S03b: ok"; `node tools/verify.mjs --only typecheck` -> exit 0; `--only lint` -> exit 0; `--only check` -> exit 0 ("verify: pnpm check ok").

Package tests: 2.9 s

No full `pnpm verify`, as the brief says.

Rule 14: nothing searched and no dependency added; the fitting rules and the two ways of dividing a file are this product's own (design 7.5, definitions 10 to 14).

Deviations:
- With `oneRatio` the other pictures take the proportions of the finished first picture, not of its unrounded wish, so that definition 13 holds on whole numbers (in DECISIONS).
- A video with bytes that are no positive whole number is `too_small`, like a size (in DECISIONS).

Skipped: none.
