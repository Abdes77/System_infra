# TPERFS04b review

No changes needed.

The step changed no product code and no sensitive file (`Changed sensitive files: none`), so this review does not count as the independent review of docs/REQUIREMENTS.md section 12. No frozen contract file changed.

What I checked:
- **Cause and repair.** `autobuild/reports/TPERFS04a-cause.json` says `cause: "none"` and gives the medians 20/20, 82/91 and 282.5/305. The report and the new `docs/DECISIONS.md` line quote the same values. The brief says a `none` cause changes no product code. `git diff --quiet e8fbec6 dab481d -- packages apps tools e2e templates` holds, and the working tree changes only `autobuild/state.json`.
- **The K4 series, `autobuild/reports/TPERFS04b-k4.json`.**
  - Base is `42269c6aa450daec822ab462c30e89f98496e613` with 5 runs. Head is `worktree: true` with 5 runs.
  - Every run has `targetMet: true` and `failed: 0`, with at least 5,101 requests.
  - The file has `verdict: "at level"`, `limitMs: 600`, `specTargetMet: true` and `step: "TPERFS04b"`.
  - I recomputed the medians from the runs: steady p50 13/14, steady p95 34/36, total p95 63/69 (head/base). They match the report, `docs/DECISIONS.md` and `docs/KPI_LOG.md`.
  - The file is newer than every tracked or unignored file under `packages` and `apps`, using the gate's own `git ls-files -co --exclude-standard` check, including after my verify run. Only ignored `apps/client/dist` build output is newer, and the gate does not count it.
- **The report.** It has the lines `Cause:`, `Repair:`, `Before and after:` (all three trees, the single series, "0.6 s met") and `Changed sensitive files:`. "0.6 s met" is correct: 63 <= 600.
- **Frozen files.** The TPERFS01, TPERFS02b and TPERFS03 tests, `tools/kpi`, `tools/rehearse` and the TPERFS04a reports are untouched.
- **Cleanup.** `git worktree list` shows only this repository, and `pgrep` finds no stack, worker or rehearsal process.
- **K1 and K2 case counts (item 6).** `autobuild/kpi.json` is not changed by the step.
- **`pnpm verify`.** I ran it myself and it exited 0: `Test Files 793 passed | 15 skipped`, `Tests 30988 passed | 25 skipped`, `verify: ok`.
- **Licences (reviewer rule 7).** Nothing was copied, so `THIRD_PARTY.md` needs no row.

Findings: none
