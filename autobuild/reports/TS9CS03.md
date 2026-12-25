STATUS: DONE

Attempt 3. The extractors and tests of the earlier attempts were reviewed against the brief and kept. This attempt changed one thing: a helper's name in `totals-plan.test.ts` (see Deviations).

## Done when

1. `pnpm test packages/server/test/totals packages/server/test/background/totals-plan.test.ts`: `Test Files 3 passed (3)`, `Tests 92 passed (92)`.
   - `report-shapes:` (6 tests), `report-malformed:` (2, each run for all four blocks) and `report-computed:` (1) in `packages/server/test/totals/shapes.test.ts`.
   - `plan-report-page:` (1) in `packages/server/test/background/totals-plan.test.ts`.
2. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each, run after the full verify on the same tree. Typecheck took 0.4 s there; it also ran inside the full verify.
3. The full `pnpm verify`, run once to its end on the final code and tests: `Test Files 2368 passed | 34 skipped (2402)`, `Tests 96880 passed | 63 skipped (96943)`, `verify: ok in 1917.0 s`. This step added no skipped test.

Verify: exit 0

Reused: `plan`, `readMeasure`, `readFilter`, `readGroupBy`, `measureStep`, `filterStep`, `defineTotalsShapes` and `storedTypeIn` (computed fields read as unknown); in the tests `publishBodies`, `pageBody`, `block`, `planOnce`, `shapesOf`, `both`. `groupStep` now takes the name of the setting. New: `readDateField` (used by `range` and `dateFieldId`), `optionalGroupStep`, `measuresStep`, `rangeStep`, `dateFieldStep`. No outside code was searched for or used: the step is platform-specific.

Deviations:
- The brief gives `totals-plan.test.ts` for added cases only; this attempt also renamed its existing local helper `only` to `measuring` (its definition and four uses). The gate's pattern for skipped tests, `\.(skip|only|todo)\(`, matched the object spread `...only('hours')`. That was a false match: the helper builds an expected shape and no test was skipped or focused, before or after. No expectation, test or check changed. The helper was there before this step, so a merge with another track that uses the old name needs the new one.
- A member whose getter throws gives `unplannable: 'settings'` (the existing catch of `totalsShapesOf`), not the reason of that member. Recorded in `docs/DECISIONS.md`.

Skipped: none
