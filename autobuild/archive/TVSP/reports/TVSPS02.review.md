No changes needed.

What I checked:

- Both test files compared with the plan commit (`node autobuild/checks/base.mjs` gives ba97655a0392; `git diff ba97655a0392 HEAD` on them is exactly the step's diff):
  - `packages/permissions/test/service.test.ts`: `round < 150;` and `round < 300;` are still there, as are the 4 users per round, the 14 rows, `allowedByService > 500`, `refusedUnions < 100`, the label text and `expect(allows(user, row, id), label).toBe(true)`. The only change moves `allows(service, row, null)` out of the per-user loop into `allowedRows`. That judgment depends only on `service` and the row: `evaluate` is pure and draws no random numbers. So each non-refused user is still checked on the same rows, the generator draws in the same order and the counters are unchanged. The sibling test (300 rounds) is untouched.
  - `packages/server/test/custom-domains-safety.test.ts`: every `readFakeInbox(to)` became `readFakeInboxSince(to, since)`, with `since = Date.now()` taken at the start of the test. `readFakeInboxSince` filters on the `Date.now()` at the start of the file name, written by the fake provider in the same process; it does not use the file's mtime, so the clock cannot drift between them. Results are still sorted by `sentAt`. The `before` counts, `slice`, the four "nobody else" addresses, the `emails_sent` checks and the second-drain check are unchanged, and every message the deltas count is written after `since`.
  - `packages/server/src/adapters/email.ts` and `packages/permissions/src` are unchanged. `Changed sensitive files: none` is correct.
- `tools/test/under-load.mjs`:
  - It never passes a timeout option. `parseArgs` refuses any argument other than `--runs`, `--file` and `--name`.
  - `judge` counts a run only when there is exactly one matching full name, no other test with status passed or failed, status `passed`, `duration < 5000` and exit 0.
  - The four load phases run in their own process groups and are started again on exit. Their logs go to `.tmp/tvsp/load-<phase>.log`, and nothing writes to `.tmp/verify/`. `pnpm check` runs `tools/checks/index.json`, not the verify selftest.
  - The target runs only after the first vitest results, each run in its own group. Stopping kills the process groups plus a `ps` walk of the descendants, at the end, on error, on SIGINT/SIGTERM and on exit.
- `tools/test/under-load.test.ts` covers every verdict case the brief names (missing, two matches, another test ran, skipped, failed, 5,000 ms or more, one passed match below 5,000 ms) and the regex escaping. It does not start the suite.
- The builder's harness logs `.tmp/tvsp/s02-load-1.log` and `s02-load-2.log` both end with 20/20 and `exit 0`, with no `NOT COUNTED` lines. No load processes were left running. I did not rerun the harness because I changed neither the harness nor the two test files.
- Commands run:
  - `pnpm exec vitest run packages/permissions/test/service.test.ts packages/server/test/custom-domains-safety.test.ts tools/test/under-load.test.ts`: 3 files, 60 tests passed.
  - The rounds grep printed `rounds-ok`.
  - `node autobuild/checks/loosening.mjs`: `loosening ok … flags 0 -> 0`.
  - Biome on the four files: clean.
- Records and licences: `docs/DECISIONS.md` ends with the three `- TVSPS02:` lines. Nothing was copied, so no `THIRD_PARTY.md` row is needed. No frozen contract file changed.
