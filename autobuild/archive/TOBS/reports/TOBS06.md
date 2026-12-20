STATUS: DONE

- `pnpm verify`: exit 0 ("verify: ok").
- Checks 1 to 7 of plan step 6 (printed with the node -e command and run with sh): all exit 0. Check 7 printed "runbook ok: docs/RUNBOOK.md has 8 sections".
- Added: the RUNBOOK paragraph, ARCHITECTURE `## 22. Error reports to Sentry (track TOBS)`, the THREAT_MODEL cell text, the HUMAN_TODO 9.3 `(from TOBS)` sub-item, and the BUILD_REPORT TOBS06 row set to `done`. No line was removed or changed in any of them.

Deviations: ARCHITECTURE section 22 says the 50-frame cap keeps the newest frames. The code does this: `slice(0, 50)`, then reverse. It lists the test files by role, not as six paths. Nothing was added to DECISIONS.md.

Skipped: the live Sentry check (`SENTRY_DSN=<dsn> pnpm test:live sentry`) is not run here because no DSN exists. It is in `docs/HUMAN_TODO.md` item 9.3.
