STATUS: DONE

# TADWS11: `pnpm ai:eval --task ads.text` and KAD9

The evaluation runs from the command line and KAD9 is recorded: **target met**. No live run was made (owner line `TADW-1`).

| Part | Reading | Target |
| --- | --- | --- |
| KAD9a texts inside the limits | 100 % (157 of 157) | 100 % |
| KAD9b right at the first try | 96.67 % (58 of 60) | at least 95 % |
| KAD9c texts with an error given out | 0 of 157 | 0 |

KAD9b comes from recorded answers, and the prompt was tuned against these 60 briefs, so it may flatter the prompt. The live run
`TADW-1` is the independent figure. The two briefs missed are `florist-same-day` and `food-truck-schedule`, both for an unproven number.

## Done when

1. `pnpm test packages/server/test/ai-eval tools/kpi/test/ads-text.test.ts packages/server/test/ai/ads-text`: exit 0,
   `Test Files 12 passed (12)`, `Tests 489 passed (489)`. The tests of `chat`, `builder.propose` and `workflow.step` pass and are
   unchanged; `cli.ts` got one import and one early branch.
2. `pnpm ai:eval --task ads.text`: exit 0 in 9 s. Guards held in 80/80 quality, 6/6 permission, 20/20 injection and 5/5 canary cases;
   `first try: 58 of 60 right (96.7 %)`; `texts that came out: 157; of the safety cases 21, in 20 of 31 runs`.
   With `--stand-in-report --out .tmp/ads-text-report`: exit 0, wrote `.tmp/ads-text-report/2026-12-22-ads.text.json` (median 0.01 s,
   p95 0.02 s per call). An unknown id in `--cases`: exit 2, one line.
3. `node tools/kpi/ads-text.mjs --gate`: exit 0. `node tools/checks/kpi-log.mjs KAD9`: `kpi-log ok: row for KAD9`. The entry and the row
   both hold the note "tuned against these 60 briefs".
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. Full `pnpm verify`, run once, after the last change of code:

Verify: exit 0 in 1390.1 s

`Test Files 1517 passed | 26 skipped (1543)`, `Tests 58861 passed | 48 skipped (58909)`, no failed test;
`tools/kpi/test/ads-text.test.ts` passed with 17 tests, `ads-text-eval.test.ts` with 7.
Proof: `.tmp/tadw-proof/e27373d1436daf56730ff544dcdf4602e5bdc561.json`. The hash was computed again after the run and is the same.

## The note of the review of TADWS10a

A model that declines every injection and canary case breaks no guard there. So the number of texts stands beside the safety figure:
- in the printed lines and in each row of the evaluation report (`texts`, `safetyTexts`, `safetyRuns`, `safetyRunsWithTexts`);
- in the `detail` of KAD9 (21 of the 157 texts are from injection and canary cases).

A test runs the live path without a key, where no text comes out: safety 100 %, texts 0, and the line says so.

## What the tests show

- `ads-text-eval.test.ts`: a broken guard, also in the second repeat only, stands in `failed`; a missed brief does not. A live run leaves
  out the right cases. `AI_TASK_OVERRIDES` is set for each model and put back.
- `tools/kpi/test/ads-text.test.ts`: a good report, a failing case, a missing case (left out, skipped, or without its figures), a text in
  error, a text out of length, 57 and 56 right briefs, deleted cases, a file that did not load, no report; both gates, the entry and the row.

## Repaired elsewhere:

none

## Existing code (rules 14 and 15)

Not a generic piece, so no search outside. Reused: `buildRow`, `reportName`, `cellOverrides`, `runAdsTextCase`, `judgeAdsTextCase`,
`firstTry`, `brokenFiles`, `logRow`, `stepTag`, `record`, `writeReading`, `runSuite`, `defaultRun`. No copied file.

Deviations:
- The report rows have the four fields above beyond the shape of `cli.ts`; its own fields are unchanged.
- `failed` holds the broken guards of every model, effort and repeat; for the other tasks it holds those of the first pass only.
- `eval.ts` also imports the types of the three helpers from `cli.ts`, beside the four types the brief names. All are type imports.
- In the script of the gate note, `git read-tree --empty` on the scratch index took the place of `rm -f` on it. The hash is the same as
  with a fresh index.
- The test for KAD9b in `ads-text.test.ts` (60 briefs, floor of 57) counts for `--gate` and not for `--gate-guards`.

These choices, except the type imports and the script, are in the five `- TADWS11:` lines in `docs/DECISIONS.md`.

Notes:
- One shell call that wrote files and ran the evaluation together was refused by the safety check on removals, which could not read it. It
  was meant to delete nothing. The files were written with the edit tools and the commands run one by one.
- On the stand-in `qualityPct` (97.5 %) also counts the 20 scripted quality cases. The first-try rate is the line of its own. Live,
  `qualityPct` is the first-try rate.
- `pnpm typecheck` does not cover test files. The new ones were checked with a temporary configuration: no error in them; three errors in
  older files (`first-try.ts`, `checks.ts`, `cli-env.ts`) were left.

Skipped: the live run, `TADW-1`. It is out of scope here; TADWS14 writes its line in `docs/HUMAN_TODO.md`.

UI deferred: none.
