# Chain F, R21: five test shards on GitHub: independent Claude review

Head e60789db0b (branch chain-f-ci-shards) on main 6dac108cf2, 25 December 2026. The reviewer did not see the work.

**Verdict: APPROVED**, with one wrong comment to correct before the merge (S1). No fault in what runs.

## SHOULD

- **S1: the header of the workflow still says three.** `.github/workflows/ci.yml:3` and `tools/checks/ci-workflow/ci.yml:3`: "`tests` (the test files in three equal parts, a machine and a PostgreSQL each)". It must say five, in both copies (they are compared byte for byte). A comment only: no new review is needed for that one word.

## What was checked

1. **The copies.** `cmp`: identical. In each, only two lines changed: `shard: [1, 2, 3, 4, 5]` and the divisor of `--shard`, from 3 to 5. The limit of 30 minutes, `fail-fast: false`, the services and the steps are unchanged. `node tools/checks/ci-workflow.mjs`: exit 0.
2. **`verify`.** Unchanged: `needs: [static, tests]`, `if: always()`, `test "$STATIC" = success && test "$TESTS" = success`. The result of a matrix job is `success` only when every part is. Seen on GitHub with three: in runs 51754995416 and 51749804824 only `tests (3)` was cancelled, and `verify` ended in `failure`.
3. **The files** (`vitest list --filesOnly`, no test run): 535 + 534 + 534 + 534 + 534 = 2,671, the unsharded count; 2,671 distinct, none missing, none twice.
   - `ALONE_FILES`: shard 1 has `intake/decide/speed`, shard 2 `sql-isolation`, shard 3 `implies` and `tenant-drain`, shards 4 and 5 none. Each still runs in `node-alone`, after the other files of its own machine.
   - Evenness by time, an estimate: the file times in two GitHub logs, summed by new shard. Run 51744581712: 1,667, 1,810, 1,570, 1,905, 1,859 s (three shards: 2,877, 2,754, 3,180 s). Run 51754995416, whose shard 3 was cut and so lacks its last files: 1,777, 1,865, 1,524, 2,006, 2,169 s (three shards: 3,064, 2,671, 3,606 s). These are sums over parallel workers, not wall time. The longest new shard is about 60 % of the longest old one, so roughly 18 to 20 minutes of the 30.
   - The cut shard was slow, not stuck: its last file finished one second before the job was cancelled. More shards are therefore the right remedy.
4. **The changed cases of `ci-workflow.test.ts`.** 6 cases changed, none dropped, and each is the same fault as before (a part missing, a part twice, an exclude, a fixed part, a swallowed failure, a shell). `change()` fails a case whose text is not found, and every replacement differs from what it replaces. The rule `runsEveryShard` is unchanged and takes its count from the matrix. The cases of `browser` keep `/3`, rightly.
   `ci-workflow.test.ts` and `shards.test.ts`: 177 of 177 passed. `shards.test.ts` reads the count from the workflow; its six listings take about 1.5 s each here, against a limit of 120 s.
5. **Other places that assume three.** Only S1. ARCHITECTURE, HOWTO and HUMAN_TODO are right (six machines: `static` and five). The other hits are the browser suite, which stays at three, dated records, and sample arguments (`2/3`) in `verify-runner.test.ts`. No script reads the names `tests (n)`.

## Note

- Each run now starts nine machines at once instead of seven (`static`, five `tests`, three `browser`). When many runs overlap, they may wait longer for a machine; the 30 minutes of a job count only from its start. Not measured.
