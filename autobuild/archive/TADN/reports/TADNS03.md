STATUS: DONE

# TADNS03: Totals, rates, pacing and waste

`totals`, `rates`, `smoothedRate` (`packages/ads-signals/src/rates.ts`), `pacing` (`src/pacing.ts`) and `waste`
(`src/waste.ts`) are built and exported from `src/index.ts`. Every case of their five case files passes under
happy-dom and node. No frozen case, `types.ts`, `defaults.ts` or earlier file was changed.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables totals rates smoothedRate pacing waste`:
  `tadn-checks tables: ok, 43 rows of the spec`, exit 0.
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS totals rates smoothedRate pacing waste`:
  `tadn-checks exports: ok, 6 runtime exports`, exit 0.
- `node autobuild/steps/tadn-checks.mjs tests rates.test.ts:20 rates.node.test.ts:20 pacing.test.ts:20 pacing.node.test.ts:20 waste.test.ts:25 waste.node.test.ts:25`:
  `tadn-checks tests: ok, 1572 tests of packages/ads-signals`, exit 0. Passed tests per file: rates 307 and 307,
  pacing 127 and 127, waste 143 and 143 (happy-dom and node).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.
  The first lint run failed on import order in my four new test files; `biome check --write` fixed them.
- `docs/DECISIONS.md`: seven `- TADNS03:` lines (contract section 2 points 1 and 8, a limit of 0,
  `Totals.days`, `expectedMinor`, whole leads for the sum, no `Math.exp`).
- The report lines `Rule 14:`, `Corrected:` and `Time:` are below.
- Full `pnpm verify`, run once in the background to its end, then `proof TADNS03`:
  `tadn-checks proof: ok, 52010 tests in 1420 files, autobuild/reports/TADNS03.verify.json written`.

Verify: exit 0 in 1009 s
52010 tests passed, 46 skipped, 0 failed; 1394 test files passed, 26 skipped (1420).

## Tests beyond the cases (both environments)

- Results are new objects and share nothing with the input; the input stays as it was.
- Parts 0.1, 0.2, 0.3 give 0.6 for every assignment to the days and every order of the rows.
- 1,000 pairs of λ and a count from `seeded(4106)`, λ from 0.01 to 10^5, against `test/reference.ts`: the run
  prints 500 and 500 compared (1,000 of 1,000), with no disagreement.
- More leads never make the probability smaller; more spending never makes it larger.

Rule 14: searched only as the brief says. `simple-statistics` (installed, ISC) has `poissonDistribution`, which uses
the exponential function and stops at a sum of 0.9999, and `src` may import nothing. So the sum, the totals and the
divisions are own code in `src`, and that package stays the check in the tests. No further search, no copied file.

Corrected: none

Time: one call of `waste` at the largest λ the limits allow (spend 10^12, target 1, tolerance 0.5, so λ = 2 × 10^12)
took 253 to 259 ms over three calls by hand under node (with 0 and with 10^12 leads).

Deviations: none.

Skipped: none. No live check, screen or key belongs to this step.
