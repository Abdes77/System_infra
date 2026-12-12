# TPERFS04a review

What I checked: the brief; the diff 7f29831..c6b8c2e (`tools/kpi/k4-compare.mjs` and its test,
`tools/rehearse/load.mjs`, `upgrade.mjs`, `test/latency.test.ts`, `package.json`, the three result
files, the report, the `docs/DECISIONS.md` and `docs/KPI_LOG.md` lines). I also read the
surrounding code: `tools/kpi/k4.mjs` (`parseResult`, `k4Reading`), `tools/kpi/k3.mjs` (`stepTag`,
`logRow`), and the load child's message handling in `upgrade.mjs`.

- The tool follows the brief. It covers the arguments, the alternating order, the quiet wait,
  worktrees outside the repository that are removed unless `--keep`, the `--head-harness` refusal
  against the plan commit, the refusal plus "no reading" row, the result fields, `limitMs`, the
  verdict, `specTargetMet`, the KPI_LOG row and the `--gate` exit. It has no injection path:
  `spawnSync` runs without a shell, and option values that start with `--` are refused.
- I checked the cause rule against the brief, including `>=` for the factors, a strict "above" and
  `n - 1` counted per number.
- I re-ran `--cause` on both run files. It prints exactly the `cause`, `medians` and `runs` of
  `TPERFS04a-cause.json` (`none`, 8 runs each, `moreNeeded` false). On the first file alone it
  prints `moreNeeded: true` (389 > 1.2 x 294), which is why the second file exists.
- I recomputed the evidence by hand from the run files: 2 of 8, 2 of 8 and 4 of 8 head runs above
  base's medians, switch p95 medians 602 and 577.5, online 119.5 and 212.5. All are correct.
- The run files use the full commit ids and hold 5 + 3 runs of each tree. Every run has `phases`
  and `steady`, 0 failed and `targetMet` true. The phase counts add up to each run's total.
- `git worktree list` shows this repository only, and no rehearsal process is running.
- No file under `packages/`, `apps/`, `e2e/` or `templates/`, nor `tools/kpi/k4.mjs`, was changed.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Problems found and what I changed

1. **`latencyBy` could crash the load child on a long rehearsal (moderate).**
   `Math.min(...answersOfB)` spreads every answer of build B as call arguments, one per answer.
   At about 300,000 answers this throws `RangeError: Maximum call stack size exceeded`. The throw
   happens in the load's `stop()`, so the rehearsal would get no totals and K4 would read
   nothing. Today's runs make about 5,100 requests, so they were not affected. A longer or
   higher-rate rehearsal would fail.
   - Fix: `tools/rehearse/load.mjs` now finds the first answer of B with a loop.
   - Test: `tools/rehearse/test/latency.test.ts`, "finds the first answer of B among more answers
     than a call takes arguments" (300,000 samples). I confirmed it fails on the step's code with
     that RangeError and passes after the fix.
2. **A doc comment was misplaced in `tools/rehearse/upgrade.mjs` (minor).** The new `phase()`
   method was put between the comment "The number of requests the load has answered now." and
   the member it described, so the method had two stacked comments. I moved `phase()` above that
   comment. Behaviour is unchanged.
3. **One number in the evidence text was wrong (minor).** The `where` text of
   `autobuild/reports/TPERFS04a-cause.json` said the second file's online p95 is "26 to 30 ms
   both". Base reads 25 to 29 ms, so I changed it to "25 to 30 ms on both trees". `cause`,
   `medians` and `runs`, which the gate compares, are untouched.

Checks run after the changes, all passing:
- `pnpm test tools/kpi/test/k4-compare.test.ts tools/kpi/test/k4.test.ts tools/rehearse/test`:
  9 files, 101 tests passed.
- `node tools/kpi/k4-compare.mjs --cause autobuild/reports/TPERFS04a-k4.json autobuild/reports/TPERFS04a-k4-more.json`:
  the same line as the cause file.
- `biome check tools/rehearse tools/kpi`: no new findings.
- `pnpm verify`: `verify: ok`, exit 0 (793 test files passed, 30,988 tests).
