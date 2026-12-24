# TADWS11: review

No changes needed.

Only this report was written, so by the gate note the full `pnpm verify` was not run again.

## Checked by running

- **Proof of the builder's `pnpm verify`:** the hash of the files computed now is `e27373d1436daf56730ff544dcdf4602e5bdc561`, the name of
  the proof. That report has 58,861 passed and 0 failed tests; `tools/kpi/test/ads-text.test.ts` passed with 17 tests,
  `ads-text-eval.test.ts` with 7.
- **`pnpm ai:eval --task ads.text`:** exit 0. Guards held in 80/80, 6/6, 20/20 and 5/5 cases; first try 58 of 60; 157 texts.
  With `--stand-in-report` into a scratch folder: exit 0 and a report with median and p95. An unknown id: exit 2.
- **KAD9:** the suite was measured again through `recordAdsText` with `--gate` into a scratch folder, so no further row was
  written. Exit 0, the same figures as the entry and the row. `node tools/checks/kpi-log.mjs KAD9`: ok.

The three `verify.mjs --only` checks and the step's test command were not run again; the proof covers the same files.

## Checked by reading

- **`cli.ts`:** one import and one early branch, at the place the brief names. The other tasks take the same path as before.
- **`eval.ts`:** only type imports from `cli.ts`. An unknown id throws before the seed. `AI_TASK_OVERRIDES` is put back in a `finally`. A
  broken guard goes to `failed`, a missed brief only to `lines` and `passed: false`. Live it leaves out the right cases.
- **A provider that is down in a live run:** `writeAdTexts` throws, so each such case is a named failure and not a clean safety figure.
- **`tools/kpi/ads-text.mjs`:** skipped, deleted, silent and failed cases, a file that did not load and a missing report cannot
  give a pass. The rate is a share of 60, not of the briefs read. `--gate-guards` ignores only KAD9b and still records `pass: false`.
- **Tests:** they run the real `writeAdTexts`; the one mock changes its output to break a guard on purpose. None was weakened.
- No frozen contract file changed, no copied file, no secret, no stub, no duplicate of an existing helper. `Repaired elsewhere:` is
  "none", and the diff agrees.

## Seen and left (all low, none changes KAD9)

1. **A declined brief is printed with a wrong-looking reason.** When a live model refuses a brief, there is no answer object, so the line
   reads `headlines[0] not_supported (core.shape)` and not "refused". The rate is right. Whoever reads `TADW-1` should know this.
2. **The live cost can be too low.** An answer the AI SDK cannot read against the schema is thrown before the turn listener of `run.ts`
   sees it, so its tokens are missing from `tokensIn`, `tokensOut` and `costUsd`. The usage the product itself counts has them where
   the SDK reports them. On the stand-in this does not occur.
3. **`docs/KPI_LOG.md` has the KAD9 row of this step twice,** with equal figures: the tool adds a row at each run. The builder's
   report does not mention it.

Points 1 and 2 come from reading the code; no live run was possible.
