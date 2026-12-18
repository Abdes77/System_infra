# TS9AS08 · Acceptance run of track TS9A

## Outcome

The track's acceptance commands (`autobuild/SPEC.md`, "KPIs of this track"; design part 32,
section 9, TS9A) have run once on the final code and their readings are in `docs/KPI_LOG.md`:
K1 0 leaks with the `TS9A case` cases included, K2 100 %, KR1 (`pnpm test:replica`) passed (or
recorded as not run, never as passed, when TS9AS04 recorded the sandbox's refusal), KR2 recorded and
the copy at most 20 % slower, the browser suite 100 % with none skipped and at least its floor, and
K3 to K7 at target and not worse than their readings at the track's start commit
`336fbc5749fb1cd5e2820ca74e9c2c6b23a2199d` (main as the track started; no product code of the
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
3. Start readings. `git worktree add --detach .tmp/ts9a-start 336fbc5749fb1cd5e2820ca74e9c2c6b23a2199d`;
   in it `pnpm install --frozen-lockfile --offline` (else without `--offline`), then `pnpm kpi:k3`,
   `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7`, one after the other. Write
   `autobuild/reports/TS9AS08.kpi-start.json` as `{ "commit": "336fbc5749fb1cd5e2820ca74e9c2c6b23a2199d",
   "K3": ..., "K5": ..., "K6": ..., "K7": ... }` with the entries exactly as the worktree's
   `autobuild/kpi.json` holds them; they must be fresh readings, not the entries that commit already
   carried (the plan's check compares them with `git show 336fbc57:autobuild/kpi.json`). Then `git worktree remove --force .tmp/ts9a-start` and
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
- `autobuild/reports/TS9AS08.kpi-start.json` holds the start readings of commit 336fbc57.
- K3 to K7 are at target and inside the margins of step 4; KR2 at most 20 % slower.
- `docs/KPI_LOG.md` has the rows of step `TS9AS08`; the report has every label listed above.
- No worktree `.tmp/ts9a-start` is registered; no server is left running; no file outside "Owns" changed.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` (TS9AS09).
