STATUS: DONE

TS9CS08: `pnpm kpi:totals` measures a fourth shape, `sum by two keys` (sum of `price` by `status`, then `assignee`). TS9B-KT1 is met for all four shapes at 2,000,000 records, without tuning.

## Done when

1. **`pnpm test tools/kpi/test` passes.** Output: `Test Files 40 passed (40)`, `Tests 792 passed (792)`. `packages/records/src` was not changed (`git diff --stat -- packages` is empty), so `pnpm test:rollups` was not needed and not run.
   - `two-keys-shape:` three tests: the list of questions (four, the second still the one the lag part asks, the new one last); the reading (three of four questions are refused, the slowest of the four is the value); the small run on the test database, where the fourth question gets its times.
   - `two-keys-live:` one test: `answersPart` with `category` as second key refuses with `"sum by two keys": call 1 was computed on the records (...), 0 of 3 calls timed`; the real question on the same rollups gets its times.
2. **autobuild/kpi.json holds TS9B-KT1 of this step.** `TS9B_STEP=TS9CS08 pnpm kpi:totals --build --answers --gate` ended with exit 0: value 38.91, pass true, `detail` starts `TS9CS08 2026-12-25T12:13:04.948Z: worst p95 38.91 ms` and ends `sum by two keys p95 21.14 ms`.
3. **docs/acceptance/k3-vs-base.json names the base commit** `a71abc736fdedc48b95b5cc72675b3f14c8896ce`, which is what `git log -1 --format=%H --grep='^TS9CS02: '` gives; step `TS9CS08`; exit 0.
4. **No worker is left, and `erp_perf` holds no rollup.** `pnpm kpi:totals --clean` said `3 rollups removed`. Afterwards `tenant.totals_rollups` and `tenant.totals_rollup_members` have 0 rows, and `pgrep` finds no process of the tools. `erp_perf` itself is kept and ready (`k3-ready: ready (3003 of 3003 index fields ready ...)`).
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** each `verify: ok`, exit 0. The typecheck runs over the workspace packages (from turbo's cache here) and does not include `tools/`, so the changed TypeScript was also checked once with `tsc` on `tools/kpi/test/totals.test.ts` and all it imports, with the options of `tools/dev/tsconfig.json`: exit 0, no error.

Verify: exit 0

One full `pnpm verify`, run after the last change of code: 2,626 test files passed and 34 skipped, 114,394 tests passed and 63 skipped, 3,435 s. This step added no skip.

TS9B-KT1: worst p95 38.91 ms, target 150 ms, met. 200 calls each after 5 to warm up; every call from stored totals; one answer of each shape equal to the live one.

| Shape | p95 |
| --- | --- |
| count by month over 12 months | 15.91 ms |
| sum of price by status | 9.09 ms |
| own records: sum of price by month | 38.91 ms |
| sum by two keys | 21.14 ms |

K3 against the start: not worse. Same data, same machine, three rounds each, before any rollup was built. Median grouped total 663.4 ms now against 658.2 ms (ratio 1.008, limit 5 % worse); median list p95 45.4 ms against 56.7 ms. Single runs of the grouped total spread from 499.9 to 702.4 ms now and from 606 to 665.3 ms on the base, so the 0.8 % is within the noise.

Tuning: none; no target was missed.

Other readings the same commands wrote: K3 list p95 43.8 ms and grouped total 683.8 ms (met); TS9B-KT4 slowest build 367.2 s (met, because `--build` was part of the command); a KS2 row for the split of the new data set.

Reused: `answersPart` with its loop, `questions`, `rollupDefs` (rollup B), `storeOf`, `withBench`, `clean`, `answersReading`, and the tools `kpi:k3`, `k3-compare.mjs` and `k3-ready.mjs`. No second harness and no new dependency. No search for outside code: the step is specific to this platform.

Deviations:
- `two-keys-live:` is a test of its own with its own bench on the small data set, not a line inside the long small run, so that its name begins with its tag. It removes its rollups at its end.
- The name of the existing small-run test now begins `two-keys-shape: a small run ...`; its older expectations are unchanged except `[3, 3, 3]`, which became `[3, 3, 3, 3]` as the brief says.
- `docs/BUILD_REPORT.md` still says "for each of 3 questions" in the table of TS9B: that is the record of that track and was left alone.

Skipped: none.
