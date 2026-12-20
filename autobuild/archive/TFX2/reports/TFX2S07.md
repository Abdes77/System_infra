STATUS: BLOCKED

One "Done when" item cannot hold: `node tools/checks/report.mjs` (and `--extras`) exits 1 because the K3 reading misses its target and the K3 row of another track says "pass". The brief forbids editing that row, so it is reported here.

## What was done (attempts 1 and 2; the work is in the working tree)

- `pg_ctlcluster 16 main start`, then `node autobuild/steps/tfx2-proof.mjs k3-accept` exit 0, on a ready index (`node tools/kpi/k3-ready.mjs` exit 0 before and after, 3003 of 3003 index fields ready). Line of my run in `.tmp/tfx2-accept-k3.log`:
  `13:56:40Z accept-k3: pnpm kpi:k3 exit 0, K3: list p95 44.8 ms, grouped total 1184.5 ms ...; target missed; start reading at the plan commit: list p95 30.9 ms, grouped total 813.2 ms`
  The gate's second run (13:59:00Z) read list p95 45.2 ms, grouped total 1508.9 ms (also missed); it is now the last line of the log and in `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- `pnpm verify`: exit 0 ("verify: ok", 580 test files passed) in the gate's log `autobuild/logs/TFX2S07.build.1.log`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S07`: exit 0 (every changed file within its paths).
- `node autobuild/steps/tfx2-proof.mjs k3-report`: exit 0 (the TFX2 section names QFX2.4, TFX2S06, tools/kpi/k3-ready.mjs and a K3 reading of the log).
- `node tools/checks/findings.mjs --report`: exit 0.
- Files changed (added lines only, 0 removed in each; checked with `git diff --numstat HEAD`): `docs/BUILD_REPORT.md` (+5: two step rows TFX2S06 and TFX2S07, the `k3-accept` command row, the QFX2.4 paragraph; still the last `## ` heading), `docs/DECISIONS.md` (+1 `- TFX2S07:` line), `docs/HOWTO.md` (+4, new section `## Check that K3's record index is ready`), `docs/ARCHITECTURE.md` (+2, after the "The step tag of `pnpm kpi:k3`" paragraph in section 17), `autobuild/kpi.json` and `docs/KPI_LOG.md` as `pnpm kpi:k3` wrote them. (`autobuild/state.json` is the orchestrator's.)

## What fails

`node tools/checks/report.mjs` and `node tools/checks/report.mjs --extras`, exit 1:

```
report: failed:
  K3 verdict should be "missed" as in autobuild/kpi.json
```

Cause: `autobuild/kpi.json` K3 now has `pass: false` (grouped total over 1,000 ms; the machine was slower than at the plan commit: 813.2 ms then, 1184.5 and 1508.9 ms now; list p95 stays well inside 300 ms). The check takes the first table row of `docs/BUILD_REPORT.md` whose first cell is `K3`: that is line 55, the KPI table row written by track T01B ("list p95 26.9 ms (met); grouped total 722.2 ms (met) ... pass"). That row is another track's line; the brief says not to edit it and to report it. My own row has the command as its first cell, so it cannot be mistaken for the KPI row.

Needed from the chain session: either change the verdict cell of the K3 row at line 55 of `docs/BUILD_REPORT.md` from `pass` to `missed` (and its reading), or take another K3 reading on an unloaded machine that meets the grouped-total target (not done here: another K3 run is out of scope).

## Deviations

none (nothing outside the owned paths was changed; the K3 row was not touched).

## Skipped

none.
