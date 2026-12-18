STATUS: DONE

- Not shallow: `git rev-parse --is-shallow-repository` printed `false`. Patch `autobuild/failed/TDSNS14b.patch` applied.
- `pnpm verify`: exit 0, "verify: ok in 844.0 s" (910 files passed, 32,626 tests); the fields-reconcile deadlock of TDSNS14b did not recur.
- `frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed"; `e2e-gate.mjs --reviewed`: ok.
- Browser suite unchanged since last merge of main: check passed.
- Design tests and page-data-pages: 17 files, 148 tests passed.
- K1: 0 leaks, 1514 cases. K2: 100%, 12134 of 12134. K6: 64.6 ms p95, 302.45 kB gzip (main 57 ms, 297.79 kB; within +15 ms / +5 kB).
- `docs/BUILD_REPORT.md` ends with the single `## Final build, track TDSN` section (KPI table, TDSNS14a, Not verified, Left to the chain session). `docs/DECISIONS.md` has the `- TDSNS14c:` and `- TDSNS14b:` lines.
- K4, `pnpm test:pwa` and the full browser suite are measured by the gate, not run here (as the brief says). The documents checks of TDSNS13 were not changed; I did not separately run the document grep checks beyond the report-text words (the gate does).

Deviations: none.
Skipped: none.
