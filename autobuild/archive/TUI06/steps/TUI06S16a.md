Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S16a · Acceptance: full verify, own browser specs, accessibility, K1, K2, K6, frozen and e2e gates

## Outcome

The track's readings on the finished code. You run commands and copy results; you repair nothing: every product file is protected.

1. Check that no server of an earlier run is alive (ports 3000 and 3001; `pnpm dev:stack` leftovers) and that `node tools/e2e/browser.mjs`'s browser is there. Start the database.
2. `pnpm verify` once, in the background, to its **end** (about 3,250 s here since main was merged: 97,000 tests; wait for it to its end, in several waits). It is over the 1,000 s of the acceptance suite `verify`, so that suite is not in the strict run and its old entry in `docs/acceptance/suites.json` is not yours to change: say it in the report.
3. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`.
4. The gate runs every suite of the strict list itself, one check each with its own time limit, `kpi:k1` first, then `kpi:k2`, `kpi:k6`, `test:a11y`, the CSV file, the track's own browser specs and both gates (about 25 minutes): **run none of them yourself**, not even to see early.
   After the full run of point 2 start no `node tools/verify.mjs --only …`: each start of it empties `.tmp/verify/`, and the gate reads `.tmp/verify/vitest.json` of your full run (success, no failed test, at least 57,000 tests, younger than the last commit of product code).
5. The floor of passed browser tests goes up through `node tools/accept/run.mjs --floor --raise`, which the gate runs after the suites; never by hand and never down (`autobuild/CHAIN.md`, "Generated lines").
6. **The whole browser suite is not run here** (orders 124 and 132 of the board): on one machine it is at its limit of 2,400 s until its side-by-side run is in main. The proof is GitHub's `e2e` on the pull request plus the track's own specs. The report says so in a line that starts `test:e2e: not run whole locally`, and the old entry of `test:e2e` in `docs/acceptance/suites.json` stays as it is: it is not a reading of this track and is never called met.

No screen is made or changed in this step.

## Read

- `autobuild/reports/TUI06S15c.md`; `tools/accept/run.mjs` lines 1 to 40; `autobuild/SPEC.md` section 4

## Owns

- `docs/acceptance/suites.json`, `autobuild/kpi.json` (written by the commands), `tools/accept/suites.json` (only through `--raise`), lines at the end of `docs/DECISIONS.md`

## Do not change

- Anything else. A red command ends the step: first line `STATUS: BLOCKED`, the command, its output's end, and whether the same is red on `origin/main` by what the reports say.

## Done when

- `Verify: exit 0 in <seconds> s` from the full run is in the report at the start of a line.
- `frozen --reviewed` and `e2e-gate --reviewed` exit 0.
- `.tmp/verify/vitest.json` of that run is still there. The gate then proves the rest: `test:a11y` with 0 serious or critical findings; the shell at most 350 kB and at most 1 kB over the base of main (`autobuild/kpi.json` at the merge-base with `origin/main`; after a merge of main the base moves with it, TUI06S15c point 3).
- The report has `Browser seconds:` and `Shell gzip:` (copied from TUI06S15c), `Left out: verify` with its reason, and says that the readings of the gate stand in `docs/acceptance/suites.json` and `autobuild/kpi.json`.
- `docs/DECISIONS.md` has your `- TUI06S16a:` line (a new line; the `- TUI06S16` lines before it stay).

## Working notes

- First of all, with nothing running: rebuild the LOCAL test database (drop the local `erp_test`, `pnpm db:setup`, `pnpm db:migrate`; orders 165, 166). No full verify across midnight UTC (`sealed-path.test.ts` 5b).
- One heavy command at a time; stop every server and process **you** started (by its id) before you finish. No git. Under `autobuild/` you write only `autobuild/reports/TUI06S16a.md` (first line `STATUS: DONE`) and the readings.
- A test that fails once: run its file alone, say so with both outputs, and end BLOCKED. No retry is added, no limit raised.
- **The `Verify:` line comes only from this step's own run**: its files are named after the step (`verify-<step id>.log`, `.done`), the `.done` file is deleted before the start and read only after
  the log ends with `verify: ok in ... s`. A scratch folder is shared with earlier steps and holds their old files (S03's first report quoted the run of the step before). Never copy a file from there into the tree unless you wrote it in this step. You wait for the end of verify yourself: when you end, it is killed.
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.
- Main `fccd63fb6` is in this branch (merge `88e5643c4`); the size check takes main's newer reading by itself. `Shell gzip:` is copied from TUI06S15d, `Browser seconds:` from TUI06S15c.
- Order 407: when `pnpm kpi:k6` is red through `e2e/perf/warm-start.spec.ts` alone, name it and the order. Any other red is ours.

- **The first attempt** was cut by a restart of the machine after 1,631 s; two tests of main had failed before, in files this track does not touch. `packages/server/test/isolation/experiments.test.ts` "TAB1 attack 6": a race in the test itself, proven in the database's log (it lists all tables, then reads each; another test had dropped its temporary schema `pgboss_t_…` in between). `packages/records/test/rollup/store-answer.test.ts` "memory-separate": 5,006 ms, its 5 s limit.
  When a full run ends red through one or both of these alone: run each file alone, write both outputs with the error text, and start **one** more full run on a rebuilt `erp_test`. The gate needs a run without any red; a third run is not made. Any other red ends the step as the rule above says.
- Let a red run go on to its end: vitest prints the error texts only there. If the machine restarts, the run is void: start it again from the rebuilt `erp_test` and say so; that does not count as a run.
- Stay with the run: wait in the foreground in pieces of at most 9 minutes, do not end your turn while it runs.
- Main `f4948a84c` was merged before this attempt; `git log --merges -1 --first-parent` names the merge.

- **After the green run of 25 December 2026, 03:50 to 04:40 UTC** (exit 0 in 2959.9 s, 111,457 passed, 63 skipped, on the merge `46734815c`; log `/tmp/claude-0/s/875474170873/scratchpad/verify-TUI06S16a.log`, exit code in `verify-TUI06S16a.done` beside it, report `.tmp/verify/vitest.json`): when nothing under `packages`, `apps`, `tools` or `templates` was committed or changed since, this run is the reading of the step. Confirm that from the files, start no other full run, leave `.tmp/verify/vitest.json` as it is, and write the report with every line this brief asks for.
- K1's readings, the failed case of main's and the ruling on its check stand in `docs/DECISIONS.md` (the two lines "TUI06S16, K1"): copy them into the report, do not run K1. The same for K2: the line "TUI06S16a, K2".

## Out of scope

- Repairs, documents, merging main.
