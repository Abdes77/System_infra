# Review of TADNS05: Anomaly, fatigue and comparison

One problem found and fixed. No frozen contract file changed.

## Found and changed

1. **Low: z was 0, and the verdict wrong, when only a small part of a hit is missing among very many tries.**
   `twoShareZ` took `1 - pooled` from the rounded `pooled`, which can round to 1 although the share is below 1.
   Example with the default parameters: a = 200000000000 / 200000000000, b = 200 tries and 199.99999 hits,
   28 days. The exact z is -100, but the answer was z 0, `no_difference`; right is `a_better`. The input is allowed
   (`hits` may have parts) but far from real figures. Generated inputs against `test/reference.ts` showed it:
   50 of about 55,000 extreme pairs disagreed.
   - `packages/ads-signals/src/number.ts`: `1 - pooled` now comes from the misses of both, divided by all tries.
     The formula is the same, and swapping a and b still turns only the sign.
   - `packages/ads-signals/test/compare-run.ts`: a test of this case in both environments. It fails with the old
     line and passes with the new one.
   - `docs/DECISIONS.md`: one `- TADNS05:` line.

## Checked without a finding

- The three functions against Q41.202, Q41.203, Q41.207, Q41.208 and contract sections 1 to 3: windows, order of
  the checks and refusals, cut of the hits, `round6` on both sides of every comparison, no `-0`, inputs unchanged.
- After the fix, three runs of a throw-away script against `test/reference.ts`, each with 60,000 pairs for
  `compareRates` and 20,000 series each for `fatigue` and `anomaly`, with extreme sizes and other
  parameters: 0 disagreements, no infinite number, `NaN` or `-0`.
- The tests beyond the cases: they assert what the brief asks, in both environments. No test was weakened, and the
  step changed no frozen case, `tadn-checks.mjs` or `autobuild/SPEC.md`.
- `docs/DECISIONS.md` has every line the brief names. No secret, dependency, copied file or stub.

## Commands run after the last change to the package

- `node autobuild/steps/tadn-checks.mjs tables anomaly fatigue compareRates`: ok, 40 rows, exit 0.
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS anomaly fatigue compareRates`: ok, exit 0.
- `node autobuild/steps/tadn-checks.mjs tests ...` with the six files of the brief: ok, 2880 tests, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `tsc --noEmit` in the
  package: exit 0.
- `node autobuild/steps/tadn-checks.mjs proof TADNS05 --amend`: `proof amended with 2880 package tests`, exit 0.

I did not run the full `pnpm verify`: only files of `packages/ads-signals` and `docs` changed, for which contract
section 6 asks for the amended proof instead.
