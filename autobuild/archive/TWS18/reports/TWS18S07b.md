STATUS: DONE

# TWS18S07b · Acceptance, second run

TWS18S07's report and verify record were copied unchanged from the scratchpad into `autobuild/reports/` (`cmp` of the
report was silent). K1, K2, KWS9 and the browser suite are the gate's and are not claimed here.

`git rev-parse --is-shallow-repository` prints `false`.

## TWS18S07's verify run

Verify: exit 0 in 1168 s

This is TWS18S07's run, from `autobuild/reports/TWS18S07.verify.json` (62504 passed, 0 failed, tree
`88dac0aef6788c98f3290c6fa3f340666c8bc12a`, unchanged while it ran). It was not run again: `verified` is green for the
tree as it is.

## Done when: every command of points 1 and 2 exits 0

| Command | Output | Exit |
|---|---|---|
| `node autobuild/steps/tws18-checks.mjs verified TWS18S07` | `tws18-checks verified: ok` | 0 |
| `node tools/checks/frozen.mjs --reviewed` | `frozen ok: 53 frozen files match the manifest and are reviewed` | 0 |
| `node tools/checks/e2e-gate.mjs --reviewed` | `e2e-gate ok: 0 recorded exceptions are reviewed` | 0 |
| `node autobuild/steps/tws18-checks.mjs scope` | `tws18-checks scope: ok` | 0 |
| `node autobuild/steps/tws18-checks.mjs docs` | `tws18-checks docs: ok` | 0 |
| `node autobuild/steps/tws18-checks.mjs says TWS18S07 'Deploy:' 'Deleted files:' 'For the chain session:'` | `tws18-checks says: ok` | 0 |

Deviations: none. `autobuild/state.json` shows as changed in `git status`; this step did not touch it.

Skipped: none by this step. `pnpm test:e2e` and the KPIs were not run, as the brief says.
