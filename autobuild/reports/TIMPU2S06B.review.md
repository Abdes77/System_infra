# Review of TIMPU2S06B

One problem found and fixed.

1. **Minor, correctness: a live reading just over the error mark could pass KIMP33.** `marksOf` in `packages/server/test/ai-eval/cli.ts` rounded the error of the report to 4 places, and `tools/kpi/intake-extract.mjs` compares that figure with 0.03: an error of 0.03004 was written as 0.03 and passed. The error is now kept to 6 places. Test added in `cli.test.ts`: "keeps the error of a reading fine enough to be held against a mark".

Noted, not changed:

- The sizes command prints median and p95 seconds over the answered turns only; a turn that was cut off is in the turn count and counts as too slow in the share, which is what chooses the size. When the sizes are set by hand, go by the share, not by the p95.
- The sizes command prints its figures at the end, and a reading that throws ends it: the figures of a paid live run are then lost. The reading turns provider errors into endings, so this needs a fault of our own code.
- With several models or efforts in one live report, KIMP33 is read from the first row only (recorded in docs/DECISIONS.md): run the source report with one model and one effort.

Checked:

- Titles read by the KPI command against those the evaluation file writes; failed, skipped, live-only and broken-file cases; the gate; refusal of a stand-in, partial or foreign report; `--print` writes nothing.
- The sums by half, group and language against `scoreGroups` and `scoreExtraction`; tokens, prices and turns against `extract.ts`, `model.ts` and `prices.ts`; the member `reading` is there for `intake.extract` only.
- No frozen contract file changed, nothing copied from elsewhere, no key in code or logs, no stand-in report under docs/ai-eval, `LIMITS` untouched, every changed file under "Owns" (besides the orchestrator's state and the step's report).

Run after the change: every check of the step in autobuild/plan.json (all exit 0: new test files 21 tests, `cli.test.ts` with `ai.test.ts`, `pnpm ai:eval --task intake.extract` 58 of 58, the sizes command with `--live` and no key exit 2, the KPI gate, narrow types, typecheck, lint, check); the sizes command on the stand-in (exit 0, 112 of 112 rows at each size); `pnpm ai:eval --task intake.extract --live` without a key (exit 2). The full `pnpm verify` was not run again, as the brief says for the reviewer.
