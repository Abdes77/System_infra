# TPERFS04a · K4 p95: a comparison tool, main 70afa92 against 42269c6, and the cause (no repair)

## Outcome

It is known, from measurements on this machine, whether track T12C made requests slower during
an upgrade, and where (QPERF.3 of `autobuild/SPEC.md`). The finding: K4's request latency p95
read 1,402 ms on T12C's branch, against 300 to 600 ms on `main` shortly before; 0 failed in both.
`docs/KPI_LOG.md` shows the same code reading 38 ms and 935 ms on one day, so one reading proves
nothing. This step builds the tool that compares two trees fairly, measures `main` with T12C
(`70afa92`) against `main` before it (`42269c6`), and names the cause. It repairs nothing in the
product: TPERFS04b does, from your report.

**The tool: `node tools/kpi/k4-compare.mjs`** (script `kpi:k4:compare` in `package.json`), built
like `tools/kpi/k3-compare.mjs` (read it first: the worktree outside the repository with its own
install, the alternating runs, the result file, the log row, the refusals, the clean-up).

- `--base <commit>` (required), `--head <commit>` (absent: the working tree), `--rounds <n>`
  (default 3, at least 3), `--out <file>` (default `docs/acceptance/k4-vs-base.json`), `--gate`,
  `--keep`, `--head-harness`; and `--cause <result file> [<result file> …]` (below).
- A commit is run from a detached worktree outside the repository (`git worktree add --detach`),
  with its own install; the worktrees are removed at the end (`git worktree remove --force`,
  `git worktree prune`) unless `--keep`. This is the one use of git this step makes; it does not
  touch this working tree's branch, index or files.
- Each run is `pnpm rehearse:upgrade` in that tree, one at a time (they share the database
  `erp_rehearsal`), alternating (base, head, head, base, …). Before each run the tool waits (at
  most 5 minutes) until the 1-minute load average is below 2. The line `K4_RESULT {…}` is read
  with `parseResult` of `tools/kpi/k4.mjs`. Nothing is written into `autobuild/kpi.json`.
- A run without a result line is a refusal (exit 1, no result file, a "no reading" row). A run
  that misses K4's own target (a failed request, a job lost or run twice, the old session
  failing) is kept with `targetMet: false`.
- `step` is `K4_STEP` when set, else the current step of `autobuild/state.json`, else `manual`
  (as `stepTag` of `tools/kpi/k3.mjs` does with `K3_STEP`); `at` is the ISO time of the end.
- The result file: `{ step, at, rounds, levelMs: 600, base: { commit, runs, medianP95Ms },
  head: { commit, worktree, runs, medianP95Ms }, limitMs, verdict, specTargetMet }`. `commit` is the full id
  (`null` for the working tree, then `worktree: true`); a run is `{ p50Ms, p95Ms, maxMs, total,
  failed, targetMet, phases }`; `limitMs` is 600, or 1.1 times `base.medianP95Ms` (rounded) when
  that is above 600: "main's level on the same machine" is what `42269c6` reads here; `verdict`
  is `at level` when every head run met K4's target and `head.medianP95Ms <= limitMs`, else
  `above level`. `specTargetMet` is `head.medianP95Ms <= 600`: the spec's target ("≤ 0.6 s on the
  same machine") is never loosened, so `at level` by the 1.1 times rule is a comparison verdict,
  reported beside it, never the target met.
- One row in `docs/KPI_LOG.md`: `| <date> | <step> | K4 p95 | head median <n> ms (<runs>); base
  <7 characters> median <n> ms (<runs>) | <verdict>; limit <n> ms; 0.6 s met|not met; node tools/kpi/k4-compare.mjs |`.
- Exit code: 0 once measured; with `--gate`, 1 unless the verdict is `at level`.
- **Where the time goes.** The rehearsal's load (`tools/rehearse/load.mjs`, `upgrade.mjs`) adds
  to `K4_RESULT` a member `latencyBy`: p50, p95, max and count per phase (`before`: until the
  migration starts; `switch`: from the migration to the first request answered by build B plus
  10 seconds; `online`: while the online steps run; `after`: the rest), per operation and per
  build. `phases` of a run is that member's phase part. K4's reading, its target and what the
  rehearsal does are unchanged.
- `--head-harness` copies this working tree's `tools/rehearse` into a commit's worktree before
  its runs, so an older tree reports `latencyBy` too. The tool refuses it for a commit whose
  `tools/rehearse` differs from this branch's at the plan commit
  (`git log --reverse --format=%H --grep='^autobuild: plan for erp-final-TPERF' | head -1`).
  `tools/rehearse` is the same in `42269c6`, `70afa92` and at the plan commit.

**The measurement.** `pg_ctlcluster 16 main start` first. With nothing else running, in the
background, waited for with a few blocking waits of up to 9 minutes (a run takes 3 to 5 minutes):

`K4_STEP=TPERFS04a node tools/kpi/k4-compare.mjs --base 42269c6 --head 70afa92 --rounds 5 --head-harness --out autobuild/reports/TPERFS04a-k4.json`

**The cause rule, in the tool.** `node tools/kpi/k4-compare.mjs --cause <file> [<file> …]` reads
result files of one base and one head commit (refusing, exit 1, files of other commits), pools
their runs, measures nothing, writes nothing, and prints one line `K4_CAUSE {json}`:
`{ cause, medians: { base: { steadyP50Ms, steadyP95Ms, totalP95Ms }, head: { … } }, runs: { base:
<n>, head: <n> }, moreNeeded }`. "Steady" is the phases `before` and `after` together. Over the
runs of each tree take the median of: steady p50, steady p95, total p95. With `n` head runs:

- `request-cost`: head's median steady p50 is at least 1.2 times base's, or head's median steady
  p95 at least 1.3 times base's, and at least `n - 1` head runs lie above base's median of that
  number.
- else `stall`: head's median total p95 is at least 1.5 times base's, and at least `n - 1` head
  runs lie above base's median total p95.
- else `none`. `moreNeeded` is true when the cause is `none`, head's median total p95 is more
  than 1.2 times base's and the files hold fewer than 8 runs of each tree.

Unit tests of `--cause` cover each cause, the `n - 1` count (4 of 5, 7 of 8), `moreNeeded` and
the refusal. **The cause** (`autobuild/reports/TPERFS04a-cause.json`): run `--cause` on
`TPERFS04a-k4.json`; if `moreNeeded`, run 3 more rounds into
`autobuild/reports/TPERFS04a-k4-more.json` and run `--cause` on both files. The file is that
line's object without `moreNeeded`, plus `where`, `evidence` and `repair`; the gate runs `--cause`
again and compares `cause`, `medians` and `runs`. For a cause other than `none`, find
**where**: which phase, operation and build carry the difference, then which code (a CPU profile
of the API under the same load, the statements a request sends, or switching one suspect off in a
scratch copy outside the repository). Suspects, from `git diff --stat 42269c6 70afa92`:
`packages/server/src/context.ts` and `middleware/`, `packages/config/src/server/loader.ts` (the
attribute cache and the flag per configuration version), `packages/permissions/src/policy.ts`,
`service.ts` and `vars.ts` (role conditions expanded and compiled per request),
`packages/config/src/resolve.ts`, `packages/server/src/workflows/publish-check.ts`. `where` names
files and functions; `repair` says what TPERFS04b should change and which test would hold it.
For `none`, `where` and `repair` say so, and `evidence` gives the numbers.

Builder rule 14 of `autobuild/RULES.md` (use existing code): the tool is small glue around the
rehearsal; follow `k3-compare.mjs`, use `percentiles` of `tools/rehearse/load.mjs` and Node's own
`os.loadavg`; add no dependency. Say in the report what you reused.

## Read

- `autobuild/SPEC.md` (QPERF.3); `tools/kpi/k3-compare.mjs` and `tools/kpi/test/k3-compare.test.ts`
- `tools/kpi/k4.mjs`; `tools/rehearse/upgrade.mjs` (its header, `mark`, lines 780 to 930),
  `tools/rehearse/load.mjs`; `tools/rehearse/test/` (the test style)
- `docs/KPI_LOG.md`: the rows `| K4 |` of 10 and 11 December 2026

## Owns

- `tools/kpi/k4-compare.mjs`, `tools/kpi/test/k4-compare.test.ts`, the script line in
  `package.json`; `tools/rehearse/load.mjs`, `tools/rehearse/upgrade.mjs` (`latencyBy` only) and
  their tests
- `autobuild/reports/TPERFS04a.md`, `TPERFS04a-k4.json`, `TPERFS04a-k4-more.json`,
  `TPERFS04a-cause.json`; `docs/KPI_LOG.md` (the rows the tool appends)
- `docs/DECISIONS.md`: lines `- TPERFS04a: …` at the end (the cause, the medians, the limit rule)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: `packages/`, `apps/`, `e2e/`,
  `templates/`, `tools/kpi/k4.mjs`, frozen contract files. No product code changes here.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/kpi/test/k4-compare.test.ts tools/kpi/test/k4.test.ts tools/rehearse/test`
  passes, with cases for the arguments, the medians, `limitMs`, both verdicts, `specTargetMet`, a
  run that missed K4's target, the refusals, the row, the phases of `latencyBy`, the
  `--head-harness` refusal and the cause rule of `--cause`.
- `autobuild/reports/TPERFS04a-k4.json` holds at least 5 runs of `42269c6` and 5 of `70afa92`
  (full commit ids), each with `phases`.
- `autobuild/reports/TPERFS04a-cause.json` has a `cause` of the three, the medians and run
  counts that `--cause` prints for the run files (the gate compares them), `where`, `evidence` and
  `repair`, and the report shows the rule applied to the numbers, run by run.
- `git worktree list` shows this repository only, and no server or worker of a rehearsal is
  left running.
- `docs/DECISIONS.md` ends with your `- TPERFS04a:` lines.

## Out of scope

- Any repair of product code (TPERFS04b), K4's target or what the rehearsal does, any screen
  (builder rule 16).
