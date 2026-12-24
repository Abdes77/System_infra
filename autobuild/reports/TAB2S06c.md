STATUS: DONE

# TAB2S06c · The arithmetic of baseline and forecast

Built `packages/server/src/experiments/baseline.ts` (pure, the interfaces of the brief) and
`packages/server/test/experiments/baseline.test.ts` (15 cases, both worked examples); wired
`@erp/experiment-rules` into packages/server/package.json, `.dependency-cruiser.cjs` and pnpm-lock.yaml.

## Done when

- `node autobuild/steps/tab2-checks.mjs tree TAB7`: `tab2-checks: TAB7 in the tree`.
- `node autobuild/steps/tab2-checks.mjs named '<the six texts>' packages/server/test/experiments/baseline.test.ts`:
  `tab2-checks: 15 tests passed, every asked name among them`. The file also covers one value, equal values,
  1,000 random samples (seed 4306), a smaller `hitShare` never giving fewer days, and every null case.
- `pnpm check:imports`: `imports ok: 3915 files, 18821 imports`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.
- Full `pnpm verify` through tab2-verify.sh: `VERIFY-END exit 0 in 1128 s`.

Verify: exit 0 in 1128 s

Rule 14: looked in this repository and the installed packages first. `quantile` in packages/ai-evals is a
nearest rank, but the server does not depend on that evaluation package; `simple-statistics` is only a
development dependency of experiment-rules. The caps, mean and spread are a few lines and written here;
the forecast itself is `forecast` of `@erp/experiment-rules`. The random generator of the tests is
packages/ads-signals/test/random.ts. No new outside dependency.

Settled details:
- `challengers` counts the keys other than `a` with a share above 0.
- A sample or totals without values give mean, spread and hit share 0; the caps of such a sample are 1.
- The figures of a `share` sample go through `figuresOfTotals`, so both agree to the last bit; the spread of an
  amount sample is summed from the deviations, which gives exactly 0 for equal values.
- Without a paying company the caps are rounded to the nearest whole number.
- `forecastInputOf` copies the five members of `GoalRules` into `goal`; `afterHours` goes beside it.

For later steps:
- TAB2S06b exports these names from the `index.ts` of packages/server/src/experiments; this step added no line there.
- "A baseline of 0" is `goal.baseline`: the caller sets it (from `figures.mean` or as it stores the goal).
- `figuresOfSample` of an amount with only zeros gives caps of 1 and mean 0; the case without a payer is
  `figuresWithoutPayers`, which the caller chooses.

Deviations:
- The brief says packages/server/src/experiments does not exist yet; TAB1 has since been merged and it does,
  with its `index.ts`. That file was not touched and nothing of TAB1 is imported.
- The DECISIONS lines are at the end of docs/DECISIONS.md, which is now the TAB1 section, not the TAB2 one
  (lines are only added at the end); each starts with `TAB2S06c:`.

Skipped: none.
