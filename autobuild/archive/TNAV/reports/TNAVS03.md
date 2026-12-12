STATUS: DONE

Attempt 2: attempt 1 failed only because the TNAV section of docs/BUILD_REPORT.md lacked the exact words "known gap" (it had "Known gap:"). Fixed by writing "The known gap:". No product code changed (`git diff HEAD -- packages apps e2e templates tools` is empty); the command outputs of attempt 1 in `.tmp/tnav-*.log` were reused.

Done when:
- `pnpm verify`: exit 0, 706 test files and 25767 tests passed (`.tmp/tnav-verify.log`).
- `K6_STEP=TNAVS03 pnpm kpi:k6`, run once: exit 0. "K6: navigation p95 49.6 ms ...; shell 296.35 kB gzip (production build); target met". `autobuild/kpi.json` K6: shellKb 296.35 (at most 297.14), pass true. Against main (58.1 ms, 296.14 kB): navigation is faster; shell is 0.21 kB bigger. Against the 87.2 ms comparison (written down, not gated): met (49.6 ms).
- `pnpm test:pwa`: exit 0, 9 passed.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, 52 frozen files match the manifest. `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, 0 recorded exceptions.
- The six test files: exit 0, "Test Files 6 passed (6), Tests 27 passed (27)".
- `node tools/checks/report.mjs`: "report: ok". `node tools/checks/findings.mjs --report`: "findings ok".
- Document lines: added lines only in docs/ARCHITECTURE.md (section 14 bullet naming track TNAV, inAppHref, onNavigate), docs/DECISIONS.md (two `- TNAVS03:` lines naming K6 and the known gap), docs/KPI_LOG.md (the K6 row written by the command and the QNAV nav click row), docs/BUILD_REPORT.md (`## Final build, track TNAV`, last `## ` heading, naming TNAVS01-03, QNAV.3, QNAV.4, known gap, `pnpm test:e2e`). 0 removed lines in docs; the plan's check commands pass.

Deviations: none. The full `pnpm test:e2e` was not run (the gate's job).

Skipped: none.
