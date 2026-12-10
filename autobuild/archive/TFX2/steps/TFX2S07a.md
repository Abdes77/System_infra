# TFX2S07a · K3 acceptance on a ready record index, measured once on a quiet machine, the K3 verdict cell as measured, and its lines in the documents

This step replaces TFX2S07 (rescue, 10 December 2026). TFX2S07 measured K3 on a ready index (list
p95 44.8 ms, met; grouped total 1184.5 ms, missed; its gate measured again: 1508.9 ms) and was
blocked: `node tools/checks/report.mjs` asks for `missed` in the K3 row of `docs/BUILD_REPORT.md`
that track T01B wrote (`pass`), and TFX2S07's brief forbade that edit. The check is right: the build
report states each KPI as last measured. This brief allows exactly that one cell.

## Outcome

K3 has one real reading taken on a ready record index on a quiet machine, recorded exactly as
measured (a missed target stays missed: never a second run for a better number), the documents say
so, and the build report's K3 verdict says what `autobuild/kpi.json` says.

**0. Where the earlier work is.** The replan moved TFX2S07's working-tree changes into
`autobuild/failed/TFX2S07.patch` (its lines in `docs/BUILD_REPORT.md`, `docs/HOWTO.md`,
`docs/ARCHITECTURE.md`, and its K3 readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`), so those
two files are back at their committed K3 (30.9 / 813.2 ms). `docs/DECISIONS.md` is not moved by a
replan: its line `- TFX2S07: ...` is already there (committed with the replan); leave it. Only if
`grep -c '^- TFX2S07:' docs/DECISIONS.md` prints 0, add it back at the end, verbatim:
`- TFX2S07: QFX2.4 was added on 10 December 2026 after the five planned steps had started; the run refuses a replan while a step is in progress, so the readiness command became TFX2S06 and the K3 measurement and its documents became TFX2S07, in a new milestone M3, instead of a step before the acceptance and a K3 run in TFX2S04's gate.`

**1. A quiet machine.** After `pg_ctlcluster 16 main start`, run
`node autobuild/steps/tfx2-proof.mjs idle`. It refuses while a test, browser, KPI, perf or proof
process runs or `.tmp/tfx2-load.lock` exists, prints the load average, and logs to
`.tmp/tfx2-idle.log`. The processes it names are leftovers of this build's earlier steps: stop them
(`kill <pid>`; a load group named in the lock with `kill -- -<pgid>`), remove the lock once its proof
is not running, and run `idle` again until `idle: ok`. If the 1-minute load average is above 1.0,
wait a minute (`node -e "setTimeout(() => {}, 60000)"`) and run `idle` again, at most five times,
then go on. Start nothing else (no `pnpm verify`, no test) until step 2 has finished.

**2. Measure once.** Right after `idle: ok`, run once `node autobuild/steps/tfx2-proof.mjs k3-accept`
(in the background, then wait; about 1 to 2 minutes, 5 to 6 from scratch). It seeds, migrates and
brings online the perf target, requires `node tools/kpi/k3-ready.mjs` to exit 0 before and after
`pnpm kpi:k3`, checks that `autobuild/kpi.json` and `docs/KPI_LOG.md` got that run's reading, and
appends one line to `.tmp/tfx2-accept-k3.log` (outputs in `.tmp/tfx2-accept-k3.out`). A missed
target is reported, not refused. The gate does not measure, and `k3-once` refuses more than one
`k3-accept` line since the replan commit. If an earlier attempt of this step already ran it (a line
timed after `git log -1 --format=%cI --grep='^autobuild: replan'`), do not measure again: use that
line. "K3 not measured" fails: read the reason in the `.out` file, repair nothing (the code is
protected), and report it with the last 20 lines of the `.out` file.

**3. Copy the reading** from `tail -n 1 .tmp/tfx2-accept-k3.log`: exactly the words
`list p95 A ms, grouped total B ms`, met or missed, and the start reading the line names (at the plan
commit: list p95 30.9 ms, grouped total 813.2 ms).

**4. The TFX2 section of `docs/BUILD_REPORT.md`** (`## Final build, track TFX2` stays the last `## `
heading). Re-apply TFX2S07's document lines:
`git apply --include=docs/BUILD_REPORT.md --include=docs/HOWTO.md --include=docs/ARCHITECTURE.md autobuild/failed/TFX2S07.patch`
(if it does not apply, copy those added lines by hand; never its `autobuild/kpi.json` or
`docs/KPI_LOG.md` hunks). The `docs/HOWTO.md` section and the `docs/ARCHITECTURE.md` line stay as
the patch has them. Then bring the build report's lines up to date (they are not committed, so
rewrite them freely):

- the step table `| Step | Title | Status |` ends with `TFX2S06` (as patched); `TFX2S07`, title
  `K3 acceptance on a ready record index, and its lines in the documents`, status
  `replaced by TFX2S07a (blocked: its brief forbade the K3 verdict cell the report check asks for)`;
  and `TFX2S07a`, its title from `autobuild/plan.json`, `done`;
- the row `` `node autobuild/steps/tfx2-proof.mjs k3-accept` `` of `| Command | Result |` (never a
  bare `K3` first cell): exit 0, the reading of step 3, met or missed per part, against the start
  reading, on a ready index, measured once after `idle: ok` (its load average), 10 December 2026;
- the paragraph `QFX2.4 (added 10 December 2026)`: keep its sentences on T08C's check and
  TFX2S06's repair; replace its K3 sentences with: the reading of step 3, measured once on a quiet
  machine by TFX2S07a; TFX2S07's readings the same day (grouped total 1184.5 ms and 1508.9 ms)
  were a builder's run and a second run in its gate, and the gate no longer measures; the K3 row of
  the KPI table now says the verdict of `autobuild/kpi.json` while its Reading cell keeps track
  T01B's reading; whether TFX2 changed anything on the K3 path (step 7); later plans check K3 with
  `node tools/kpi/k3-ready.mjs`.

**5. The K3 verdict cell.** `tools/checks/report.mjs` compares the first table row whose first cell
is `K3` (`grep -n '^| K3 |' docs/BUILD_REPORT.md | head -n 1`: line 55, T01B's row of `## KPIs`). It
has no write mode for it, so edit by hand: only its `Verdict` cell (the fifth), to the verdict the
check asks for (`missed` when the reading misses; when it meets, `pass` stays and the row is left).
Nothing else in that row (the Reading cell stays T01B's) and no other line of another track.

**6. `docs/DECISIONS.md`:** exactly one line added at the very end, `- TFX2S07a: ...`, naming `K3`,
`docs/BUILD_REPORT.md` and `autobuild/kpi.json`: which row changed (line, T01B's K3 row of the KPI
table), its Verdict cell from what to what (or unchanged because the reading met), and why: the
build report states each KPI as last measured (`tools/checks/report.mjs`), as `autobuild/CHAIN.md`
rule 8 treats generated lines; TFX2S07's brief forbade this cell, so it was blocked and replaced;
the Reading cell was left as T01B wrote it (rule 4).

**7. The K3 path.** List the track's product files:
`git log --no-merges --format= --name-only e1d16d0c541d1682bde99f160b2c7418a23df7dc..HEAD -- packages apps tools templates e2e | sort -u`
(the plan commit to now; about 20 files of TFX2S01 to TFX2S06). Say whether any is on the K3 path:
record list and grouping (`packages/records/src/**`, the record procedures under
`packages/server/src/procedures/`), the record index, `tools/kpi/k3.mjs`, `tools/perf/**`,
migrations. `tools/kpi/k3-ready.mjs` only reads readiness; it is not on the measured path.

No code is written, so rule 14 of `autobuild/RULES.md` does not come into play.

## Read

- `autobuild/reports/TFX2S07.md`; `autobuild/failed/TFX2S07.patch`; `autobuild/reports/TFX2S06.md`
- `docs/BUILD_REPORT.md` lines 46 to 60 and from `## Final build, track TFX2` to its end
- `autobuild/FINDINGS.md`, the row `pnpm kpi:k3 grouped total` (about line 30); the last 5 lines of
  `docs/DECISIONS.md`

## Owns

- `docs/BUILD_REPORT.md` (lines in the TFX2 section, and the one K3 Verdict cell of step 5),
  `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/ARCHITECTURE.md` (added lines only);
  `autobuild/kpi.json` and `docs/KPI_LOG.md` as `pnpm kpi:k3` writes them (never by hand); your
  report. The `owned` guard allows nothing else.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; `autobuild/steps/**`;
  `autobuild/FABLE_OWED.md`, `docs/FORMULAS.md`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`,
  `autobuild/FINDINGS.md` (the chain session's); any line already in a shared document, except the
  one K3 Verdict cell of step 5.

## Interfaces

- Consumes: `node tools/kpi/k3-ready.mjs` (TFX2S06); `tfx2-proof.mjs` `idle`, `k3-accept`,
  `k3-report`, `k3-once`, `k3-cell`, `report TFX2S07a`.
- Provides: K3 in `autobuild/kpi.json` and `docs/KPI_LOG.md`; the build report's K3 verdict as
  measured; the QFX2.4 lines the track's pull request is written from.

## Done when

Before the commands: `pg_ctlcluster 16 main start`. The gate runs each of these and does not measure.

- `pnpm verify` exits 0 (about 9 minutes: in the background, then wait), after your K3 run.
- `node autobuild/steps/tfx2-proof.mjs k3-once` exits 0: one `k3-accept` run since the replan,
  after `idle: ok`, the last line of the log, its reading in `autobuild/kpi.json` and the TFX2 section.
- `node autobuild/steps/tfx2-proof.mjs k3-cell` exits 0: no removed line but the K3 Verdict cell,
  which says the verdict of `autobuild/kpi.json`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S07a && node autobuild/steps/tfx2-proof.mjs k3-report` exits 0.
- The TFX2 section names `TFX2S06`, `TFX2S07a`, `QFX2.4` and `tools/kpi/k3-ready.mjs` and is still
  the last `## ` heading; `docs/HOWTO.md` and `docs/ARCHITECTURE.md` each have an added line naming
  `k3-ready.mjs` and `TFX2`.
- `docs/DECISIONS.md` has exactly one line `- TFX2S07: ...` and exactly one added line
  `- TFX2S07a: ...` naming `K3`, `docs/BUILD_REPORT.md` and `autobuild/kpi.json`.
- `node tools/checks/report.mjs`, `node tools/checks/report.mjs --extras` and
  `node tools/checks/findings.mjs --report` exit 0.
- `node autobuild/steps/tfx2-proof.mjs report TFX2S07a` exits 0. Your report
  `autobuild/reports/TFX2S07a.md` has the lines (each may start with `- `)
  `Idle: <the idle: ok line, and what you stopped>`,
  `K3 run: <the k3-accept line of .tmp/tfx2-accept-k3.log, as it is>`,
  `K3 verdict cell: <docs/BUILD_REPORT.md line N, from <old> to <new>, or unchanged and why>`,
  `TFX2 product files: <the files of step 7>`,
  `K3 path changed by TFX2: no|yes, <which touch the record list or grouping path, or none>`,
  and, when the target was missed,
  `Repair track: <K3 grouped total missed on a ready index on this machine: this reading, TFX2S07's 1184.5 and 1508.9 ms, 813.2 ms at the plan commit; autobuild/FINDINGS.md asks for a repair track when K3 misses on a ready index>`;
  and a heading `## For the chain session` with the same facts in a few sentences, plus that the
  Reading cell of T01B's K3 row is stale (the chain session decides whether to refresh it).

## Out of scope

- Changing `tools/kpi/k3-ready.mjs`, `tools/kpi/k3.mjs` or the K3 harness; running `pnpm kpi:k3`
  on its own; a second K3 run for any reason; the K3 repair itself (a repair track, the chain
  session's); editing `autobuild/FINDINGS.md`; the other KPIs; the pull request.
