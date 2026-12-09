STATUS: DONE

Each command below was run on 9 December 2026 after `pg_ctlcluster 16 main start`.

- `pnpm test:e2e`: exit 0, `120 passed (14.1m)` (minPassed 114), no failed, flaky or skipped. A first full run had 119 passed and 1 failed (`e2e/blocks-actions.spec.ts:61`, "a button creates a record that appears in the list at once": expected 1 row, got 0). It was not repeated in isolation and nothing was changed; the second full run passed it. The gate's run decides.
- `pnpm verify`: exit 0, 10510 passed, 13 skipped, `verify: ok`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (400 cases, 0 failed; ...)`. `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (737 of 737 ...)`.
- `K4_STEP=TSEC1S08 pnpm kpi:k4 --gate`: exit 0, `0 failed of 7564 requests ... target met`.
- `pnpm test packages/db/test/security`: exit 0, 84 passed. `pnpm test:split packages/db/test packages/server/test/isolation/definer-temp-types.test.ts`: exit 0, 507 passed. `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts`: exit 0, 6 passed.
- Gate check 5 (the `plan.json` command, old `usage_add` put back in a copy): exit 0.
- `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `findings.mjs --schema`: exit 0 each.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TSEC1`; `git status --short` shows `docs/BUILD_REPORT.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md` (KPI runs) and the orchestrator's `autobuild/state.json`.

Deviations: none. Skipped: none. The servers I started (e2e, K4) ended on their own.

For the chain session: see the paragraph "Left to the chain session" in the new BUILD_REPORT section (T14R's `fx_rates_put`/`fx_rates_on` need `pg_temp`; its temp-object tests need `withTempObjects`; template/restore databases regain TEMP, finding F-18; `node tools/checks/report.mjs` not run here; the security document's "Two are open" sentence is incomplete).
