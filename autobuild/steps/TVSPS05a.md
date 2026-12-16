# TVSPS05a · Keep the TVSPS05 repairs, narrow the isolated test set, until `pnpm verify` ends under 1,000 s

## Outcome

TVSPS05's outcome: two whole `pnpm verify` runs in a row end in at most 900 s here, never by
doing less (QVSP.2, QVSP.4), and `pnpm test:split` passes within its 960 s. Its 8 repairs are
kept, and the isolated test set is narrowed to the files that really need a fresh module context.

## Read

- `autobuild/steps/TVSPS05.md` first. Its outcome, loop, allowed repairs, "Never" list, report
  lines and Done-when all hold here, with the changes below.
- `autobuild/reports/TVSPS05.md`, the report of the attempt this step continues.
- `autobuild/reports/TVSPS04.md` and `TVSPS04.review.md` (the isolated set and why it is wide).
- `vitest.config.ts` and `tools/test/vitest-projects.test.ts`.
- `autobuild/failed/TVSPS04.review3.patch` (only for the alone project).

## Where TVSPS05 stopped

TVSPS05 repaired 8 slow files by cause (together 385.4 s -> about 175 s, every case kept; the lines
`Repaired: …` of its report), and runs 2 to 4's 5 s failures are gone. It used its 8 full runs.
The last two, on the same tree, passed at 826.6 s and 921.2 s, so they missed the 900 s margin.
`pnpm test:split` took 1,212.4 s against its 960 s limit and failed: four cases of the frozen
`packages/db/test/contract/sql-isolation.test.ts` passed 5 s. The report puts the rest in
places its brief protected:
- the import cost of the 361 files of the `node-isolated` project (about 3–4 s per server test
  file, mostly importing `src/testing.ts`);
- the frozen `sql-isolation.test.ts`, which takes 3.7–4.1 s a test under `test:split` even alone.

That work was taken out of the tree by the replan and saved as `autobuild/failed/TVSPS05.patch`.

## What to do

1. **Put the TVSPS05 repairs back.** Run `git apply --index autobuild/failed/TVSPS05.patch` (or
   `git apply` and then add `packages/db/test/held-conn.ts` and `held-conn.test.ts`). Check that
   it applied whole: the 8 repaired files and the new `held-conn` helper and test. Keep the
   `- TVSPS05:` lines already in `docs/DECISIONS.md`. Do not measure these again one by one;
   their before-and-after times are in the TVSPS05 report.
2. **Narrow the isolated set** in `vitest.config.ts` (`nodeIsolationReasons`, `MODULE_STATE_FILES`
   and the facts it reads from file text). A file whose only reason is something it undoes
   itself may move to the shared `node` project. This covers spies restored in `afterEach`/`afterAll`,
   fake timers turned back to real ones, env stubs unstubbed, and listeners removed. Repair the
   test file so it does undo it, and teach the detector to see that. Prove each moved group:
   - the moved files pass beside the shared files in three runs with `--sequence.shuffle.files`
     (three seeds);
   - `count.mjs --compare` loses no test.
   The suites under `ISOLATED_SUITES`/`ISOLATED_DIRS` (tenant isolation and permissions) always
   stay isolated; do not touch that rule. Add a case for every detector change in
   `tools/test/vitest-projects.test.ts`, and never remove or weaken a case there.
3. **The frozen `sql-isolation.test.ts`.** You may give it a project of its own that runs alone
   at the end of the run (one worker, the same environment and setup). That is the `node-alone`
   idea of `autobuild/failed/TVSPS04.review3.patch`: read that patch, take only this part, and
   add a case for it in `vitest-projects.test.ts`. The test file itself does not change.
4. Then continue TVSPS05's loop (the next slowest files by cause, the same allowed repairs), until
   two whole `pnpm verify` runs in a row end in at most 900 s.

Do not change `maxWorkers`, the pool, the sequencer's order rules, the global setup or anything
else in `vitest.config.ts` beyond the isolation lists, the detector and the one alone project.

## Bounds and report

- At most **6 full verify runs** in this step, logged as `.tmp/tvsp/s05a-verify-<n>.log`.
- At most **4 more repaired test files** beyond TVSPS05's 8. The `Repaired:` lines of your report
  are TVSPS05's 8, copied, plus yours, at most 12 in all.
- Write `autobuild/reports/TVSPS05a.md` in the form the TVSPS05 brief asks for. It needs:
  - `Verify run <n>: …` lines for your own runs only, the last two at most 900 s;
  - the `Repaired:` lines;
  - `test:split: <s> s`;
  - a `Changed product files:` line;
  - a `Changed sensitive files:` line that also names TVSPS05's (from its report);
  - one `Isolation: <n> files moved to node, <m> left in node-isolated; reasons changed: …` line.
- End `docs/DECISIONS.md` with `- TVSPS05a:` lines: one for the isolation change, one for the
  alone project if you add it, and one for each file you repair.
- If the last two runs are not at most 900 s after your runs, or `test:split` still fails, write
  `STATUS: BLOCKED` with the numbers.

## Owns

What TVSPS05 owned, plus in `vitest.config.ts` only the isolation lists, the detector and the
one alone project, and `tools/test/vitest-projects.test.ts` (new cases only).

## Do not change

The `protect` paths of this step in `autobuild/plan.json` (TVSPS05's list, without `vitest.*` and
`vitest-projects.test.ts`).

## Done when

The checks of this step in `autobuild/plan.json` pass. They are TVSPS05's, with the report check
reading `autobuild/reports/TVSPS05a.md`:
- whole `pnpm verify` under 1,000 s;
- the report;
- guards, loosening and the count compare;
- K1/K2;
- `test:legacy` (250 s), `test:split` (960 s) and the verify self-test.

Review focus: everything TVSPS05's review focus names, for the reapplied repairs too. Also, each
file moved to the shared project really undoes what it changes, so no shared file sees another's
spies, timers, env or module state. The isolation and permission suites stay isolated.
