# TFX2S07 · K3 acceptance on a ready record index, and its lines in the documents

## Outcome

K3 has a real reading taken on a ready record index, checked with the readiness command of
TFX2S06 (`node tools/kpi/k3-ready.mjs`), and the documents say so in added lines only
(`autobuild/CHAIN.md`, rule 4: other tracks' lines are never rewritten). This closes QFX2.4
(`autobuild/SPEC.md`, "Added 10 December 2026"): the K3 readiness check of T08C read a ready index
as not ready, so tracks wrote "K3 not measured". QFX2.4 came after TFX2S01 to TFX2S05 had already
run (the run refuses a replan while a step is in progress), so its acceptance and its document
lines are this step, not TFX2S04 and TFX2S05.

**1. Measure.** After `pg_ctlcluster 16 main start`, run once
`node autobuild/steps/tfx2-proof.mjs k3-accept` (in the background, then wait for it; about 1 to
2 minutes on the `erp_perf` TFX2S06 left, 5 to 6 minutes from scratch). It runs `pnpm perf:seed`,
`pnpm db:migrate --target perf`, `pnpm db:online --target perf`, requires
`node tools/kpi/k3-ready.mjs` to exit 0 before and after `pnpm kpi:k3`, checks that
`autobuild/kpi.json` and `docs/KPI_LOG.md` got the reading of that run, and appends one summary
line to `.tmp/tfx2-accept-k3.log` (outputs in `.tmp/tfx2-accept-k3.out`). A missed target is
reported in that line, not refused. "K3 not measured" fails: then read the reason in the `.out`
file, repair nothing (the code is protected), and report the failure with that reason and the
last 20 lines of the `.out` file. The gate runs the same command once more and then `pnpm verify`.

**2. Copy the reading.** From the last line of `.tmp/tfx2-accept-k3.log` (`tail -n 1`), copy
exactly the words `list p95 A ms, grouped total B ms`, whether the target was met or missed, and
the start reading the line names (at the plan commit: list p95 30.9 ms, grouped total 813.2 ms).

**3. `docs/BUILD_REPORT.md`:** lines added inside the section `## Final build, track TFX2`, which
stays the last `## ` heading (add no `## ` heading):

- two rows at the end of its step table `| Step | Title | Status |`: `TFX2S06` and `TFX2S07`,
  titles from `autobuild/plan.json`, status from `autobuild/reports/TFX2S06.md` (`done`, or
  `blocked` with one sentence why) and `done` for this step;
- one row at the end of its table `| Command | Result |`: first cell
  `` `node autobuild/steps/tfx2-proof.mjs k3-accept` `` (never a bare `K3`: the report check takes
  the first row whose first cell is a KPI id), result: exit 0, the copied reading, met or missed,
  against the start reading, on a ready index, the date;
- one paragraph at the end of the section starting `QFX2.4 (added 10 December 2026)`: T08C's K3
  readiness check (`su postgres -c` with escaped quotes inside `$( )`, so `su` stopped on `-d`
  unseen and a ready index read as not ready); the repair `tools/kpi/k3-ready.mjs` and its test by
  TFX2S06, which failed on the old command (from `autobuild/reports/TFX2S06.md` and its review);
  the K3 reading copied in item 2 (the gate measures once more: its line goes to the same log and
  `autobuild/kpi.json`); that later plans check K3 with `node tools/kpi/k3-ready.mjs`.

**4. `docs/DECISIONS.md`:** exactly one line at the very end, starting `- TFX2S07:`, naming
`QFX2.4`, `TFX2S06` and `TFX2S07`: QFX2.4 was added on 10 December 2026 after the five planned
steps had started; the run refuses a replan while a step is in progress, so the readiness command
became TFX2S06 and the K3 measurement and its documents became TFX2S07, in a new milestone M3,
instead of a step before the acceptance and a K3 run in TFX2S04's gate.

**5. `docs/HOWTO.md`:** a new section at the very end, `## Check that K3's record index is ready`,
one line: run `node tools/kpi/k3-ready.mjs` before and after `pnpm kpi:k3` (exit 0 ready, 1 not
ready, 2 cannot check; without 0 the reading is "not measured"), never `psql` in `su -c` inside
`$( )`; ending with `(track TFX2)`.

**6. `docs/ARCHITECTURE.md`:** one added line in section `## 17. KPI measurement`, right after the
paragraph that starts "The step tag of `pnpm kpi:k3`", naming `tools/kpi/k3-ready.mjs` (the
readiness of the K3 index, exit 0/1/2, run without a shell through `psql()` of `tools/db/lib.mjs`)
and ending with `(track TFX2)`.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`, section "Added 10 December 2026"; `autobuild/plan.json` (the titles of
  TFX2S06 and TFX2S07)
- `autobuild/reports/TFX2S06.md` and `TFX2S06.review.md` (if it exists)
- `.tmp/tfx2-accept-k3.log` after your run
- `docs/BUILD_REPORT.md` from the line `## Final build, track TFX2` to its end
- `docs/ARCHITECTURE.md` lines 1981 to 2030; the last 5 lines of `docs/HOWTO.md` and of `docs/DECISIONS.md`

## Owns

- `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/ARCHITECTURE.md` (added lines
  only); `autobuild/kpi.json` and `docs/KPI_LOG.md` as `pnpm kpi:k3` writes them (never by hand);
  your report. This step's `owned` guard allows nothing else.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; `autobuild/steps/**`;
  `autobuild/FABLE_OWED.md`, `docs/FORMULAS.md`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`,
  `autobuild/FINDINGS.md`; any line already in a shared document (another track's or TFX2S05's).
  If the reading misses its target and `node tools/checks/report.mjs` then asks for `missed` in a
  K3 row another track wrote, do not edit that row: report it, with the check's output.

## Interfaces

- Consumes: `node tools/kpi/k3-ready.mjs` (TFX2S06); `tfx2-proof.mjs k3-accept` and `k3-report`.
- Provides: K3 in `autobuild/kpi.json` and `docs/KPI_LOG.md`; the QFX2.4 lines the track's pull
  request is written from.

## Done when

Before the commands: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0 (about 9 minutes: run it in the background and wait), after your K3 run.
- `node autobuild/steps/tfx2-proof.mjs k3-accept` exited 0 once, its line in `.tmp/tfx2-accept-k3.log`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S07 && node autobuild/steps/tfx2-proof.mjs k3-report` exits 0.
- The TFX2 section of `docs/BUILD_REPORT.md` names `TFX2S06`, `TFX2S07`, `QFX2.4` and
  `tools/kpi/k3-ready.mjs`, and it is still the last `## ` heading (the plan's check).
- `docs/HOWTO.md` and `docs/ARCHITECTURE.md` each have an added line naming `k3-ready.mjs` and `TFX2`;
  `docs/DECISIONS.md` has exactly one added line `- TFX2S07: ...` naming `QFX2.4`, `TFX2S06`, `TFX2S07`.
- `git diff --numstat HEAD` shows 0 removed lines in every file you changed.
- `node tools/checks/report.mjs`, `node tools/checks/report.mjs --extras` and
  `node tools/checks/findings.mjs --report` exit 0.
- Your report `autobuild/reports/TFX2S07.md` has the `k3-accept` line, the reading and the files changed.

## Out of scope

- Changing `tools/kpi/k3-ready.mjs`, `tools/kpi/k3.mjs` or the K3 harness; running `pnpm kpi:k3`
  on its own (`k3-accept` runs it); another K3 run to improve the number; the other KPIs; the pull
  request (the track session's).
