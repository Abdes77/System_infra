# TS9AS08a · Acceptance run of track TS9A, replacing TS9AS08

## Why this step exists; this section wins over everything below

TS9AS08 did the whole acceptance run and all of it was green, but one check of the plan could never
pass: the reader of `.tmp/verify/vitest.json` stood after commands that empty `.tmp/verify/`. The
order is corrected (the reader is first; typecheck, lint and check run as `pnpm ...`, which does not
empty the folder). The requirements are the same. What this step does:

1. `git status`: the tree is clean. Put TS9AS08's records back:
   `git apply autobuild/failed/TS9AS08.patch` (`docs/KPI_LOG.md`, `autobuild/kpi.json`,
   `docs/acceptance/suites.json`). `autobuild/reports/TS9AS08.kpi-start.json` is already there.
   The KPI_LOG rows keep the step label `TS9AS08`: that is the run that measured them.
2. Confirm that no code changed since: `git diff --stat baf08e863 -- packages apps tools templates e2e
   package.json pnpm-lock.yaml vitest.config.ts playwright.config.ts` prints nothing. If it prints
   something, do the full run of the text below instead of steps 3 and 4.
3. Do not start `tools/verify.mjs` in any form (`pnpm verify` included) while
   `.tmp/verify/vitest.json` is there: it holds the full run of TS9AS08's attempt 2 (59,311 passed, 0
   failed, exit 0, 1,023 s). If the file is gone, or its run failed or is older than the last code
   commit, run `pnpm verify` once to its end, as your last start of `tools/verify.mjs`.
4. The long suites and KPI commands are not repeated by you: the gate of this step runs every one of
   them again (browser suite, replica, K1 to K7, the CSV timing). Run the short checks of the plan.
5. Write `autobuild/reports/TS9AS08a.md` from `autobuild/reports/TS9AS08.md` (every label line, with
   the readings and which run they come from; the `For the chain session:` line without the faulty
   check). Never write that a command ran in this step when it ran in TS9AS08.

Owns also: nothing more than below, with `autobuild/reports/TS9AS08a.md` as the report.

## Changed after the merge of main (23 December 2026); this section wins over the text below

- Main 4a3dfb7e is merged (`autobuild/reports/TS9A-MERGE.md`) and the result was independently
  reviewed (`autobuild/reports/TS9AMERGE.review.md`, expected in command 5 too). "The start" is now
  main 4a3dfb7e, so that main's own growth (its shell is 20 kB larger) is not counted as this track's.
- `pnpm verify` takes longer than its 1,000 s here (1,190 to 1,783 s measured; main alone is over it,
  `autobuild/COORDINATION.md` "Why"). Do not run it inside `accept:run`, whose limit stops it. Run
  `pnpm verify` once to its end on the final tree. The report has the line `Verify: exit 0` with the
  seconds, passed and skipped counts, and says that this is over the limit. The limit is not raised.
- `kpi:k1` took 186 to 254 s against its suite limit of 240 s. Run `pnpm kpi:k1 --gate` itself, to its
  end, instead of its suite. So command 2's list is `test:e2e,test:replica,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2`.
- The report has one more line `Time limits:` that names each suite measured over its limit, with the
  number, or that it was not run as a suite and why. Never write such a suite as passed within its limit.
  In `docs/KPI_LOG.md` the K1 row says how it was run.
- If the browser suite is over its limit or a test outside this track fails, run that test alone and
  on main in the start worktree before you call it main's; give both results.
- `docs/acceptance/suites.json` keeps main's entries of the suites you did not run as suites.
- Before the long commands: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. One at a time.

## Outcome

The track's acceptance commands (`autobuild/SPEC.md`, "KPIs of this track"; design part 32,
section 9, TS9A) have run once on the final code and their readings are in `docs/KPI_LOG.md`:
K1 0 leaks with the `TS9A case` cases included, K2 100 %, KR1 (`pnpm test:replica`) passed (or
recorded as not run, never as passed, when TS9AS04 recorded the sandbox's refusal), KR2 recorded and
the copy at most 20 % slower, the browser suite 100 % with none skipped and at least its floor, and
K3 to K7 at target and not worse than their readings at the track's start commit
`4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` (main as the track started; no product code of the
track). This step builds and repairs nothing: a failure is reported as `STATUS: BLOCKED` with its
diagnosis, so the run's rescue decides.

Reuse before port (owner, 15-17 December 2026): this step writes no code; if it ever needs a
helper, it uses what main has, and a duplicate of existing code is a MUST finding for the reviewer.

## Read

- `autobuild/SPEC.md` ("KPIs of this track"); `docs/KPI_LOG.md` the last 15 lines (row format
  `| date | step | KPI | reading | note |`); `autobuild/kpi.json` entries `K1` to `K7`
- `autobuild/reports/TS9AS04.md` (whether the standby ran) and `TS9AS07.md`

## Commands, in this order (each once; a failing one is run once more before it counts)

Run every long command in the background and wait for it; never two servers at once.

1. `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm perf:seed` (repeat-safe: the standby copies
   the whole cluster, and `test:replica`'s timeout was measured with `erp_perf` seeded). Prune closed
   test tenants so verify stays well inside its 1000 s:
   `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`.
2. `pnpm accept:run --only verify,test:e2e,test:replica,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`
   (leave out `test:replica` only when `docs/DECISIONS.md` has the line
   `TS9AS04: the local standby could not run in this sandbox`; then still record its entry with
   `pnpm accept:run --only test:replica` without `--strict`, and write KR1 "not run" in the KPI_LOG
   row), then `node tools/accept/run.mjs --floor` and `node tools/kpi/validate.mjs --pass K1 --pass K2`.
   `node tools/checks/findings.mjs --closed <id>` for TS9AS01 to TS9AS08; no finding whose step starts
   with `TS9A` may be `high` (or `critical`) without `closedBy`.
3. Start readings. `git worktree add --detach .tmp/ts9a-start 4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5`;
   in it `pnpm install --frozen-lockfile --offline` (else without `--offline`), then `pnpm kpi:k3`,
   `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7`, one after the other. Write
   `autobuild/reports/TS9AS08.kpi-start.json` as `{ "commit": "4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5",
   "K3": ..., "K5": ..., "K6": ..., "K7": ... }` with the entries exactly as the worktree's
   `autobuild/kpi.json` holds them; they must be fresh readings, not the entries that commit already
   carried (the plan's check compares them with `git show 4a3dfb7e:autobuild/kpi.json`). Then `git worktree remove --force .tmp/ts9a-start` and
   `git worktree prune`. A reading that says "not measured" is recorded as such, never as a reading.
4. Final readings in the repository root: `pnpm kpi:k3 --gate`, `pnpm kpi:k4 --gate`,
   `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`, `pnpm perf:csv`. Compare with
   the start: K3 list p95 at most 25 % + 5 ms slower and grouped total at most 25 % + 50 ms slower;
   K5 at most 25 % + 0.5 s slower; K6 navigation p95 at most 25 % + 5 ms slower and shell at most
   0.5 kB larger; K7 not lower; K4 at target (0 failed). Timings vary with load: when one is over its
   margin, run that command once more at the start commit and at the end, at a quiet moment, and use
   the second pair. A difference that stays is BLOCKED with the numbers; never explained away.
5. `ls autobuild/reports/`: `TS9AS01.review.md` and `TS9AS05.review.md` (the independent reviews of
   tenant isolation) and the other review reports of the plan exist and are not empty.
6. Stop every server the commands started; nothing listens on 3000, 3001, 3101 or 5434.

## Recording

- `docs/KPI_LOG.md`: rows with step `TS9AS08` for K1, K2, KR1, K7 and `Browser suite` (written by
  you, in the format of the last rows), and the rows `pnpm kpi:k3/k4/k5/k6` and `pnpm perf:csv`
  write themselves (K3, K4, K5, K6, KR2). K3, K5, K6 and K7 rows say "start <reading>" and "not
  worse" or "worse"; KR1 says "passed" or "not run: the sandbox refused the standby".
- The report lists, each on its own line starting with the label: `Suites:` (each suite of step 2
  with pass or fail and its time), `K1:`, `K2:`, `KR1:`, `KR2:`, `K3:`, `K4:`, `K5:`, `K6:`, `K7:`,
  `Browser suite:`, `Frozen:`, `Reviews:`, `For the chain session:` (anything outside the track that
  failed, with evidence, or "none").

## Owns

- `docs/KPI_LOG.md` (added rows), `autobuild/kpi.json` and `docs/acceptance/*.json` as the commands
  write them, `docs/DECISIONS.md` (lines at its end), `autobuild/reports/TS9AS08.md`,
  `autobuild/reports/TS9AS08.kpi-start.json`, the temporary worktree `.tmp/ts9a-start` (removed)

## Do not change

Any code, test, check, tool or configuration: `packages/`, `apps/`, `tools/`, `templates/`, `e2e/`,
`package.json`, `pnpm-lock.yaml`, `vitest.config.ts`, `playwright.config.ts`; the shared documents
other than `docs/KPI_LOG.md` (TS9AS09 writes them). Never raise a limit, skip or loosen a test.

## Done when

- The checks of this step exit 0 (they run the commands of step 2 again, `verify` included).
- `autobuild/reports/TS9AS08.kpi-start.json` holds the start readings of commit 4a3dfb7e.
- K3 to K7 are at target and inside the margins of step 4; KR2 at most 20 % slower.
- `docs/KPI_LOG.md` has the rows of step `TS9AS08`; the report has every label listed above.
- No worktree `.tmp/ts9a-start` is registered; no server is left running; no file outside "Owns" changed.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` (TS9AS09).
