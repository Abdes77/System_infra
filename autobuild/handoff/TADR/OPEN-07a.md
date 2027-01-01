# Parked on 1 January 2027, 02:40 UTC (board order 1343): TADRS07a is open

Parked, not failed. Attempt 1, no gate run, no try lost. The run is paused with this step open (`state.json`, `current`).

- **Built:** everything of the brief. `open-07a.patch` holds it: `tools/kpi/ads-bindings.mjs`, `tools/kpi/ads-bindings-lib/`, `tools/kpi/ads-bindings/selftest.mjs`, `tools/kpi/test/ads-bindings.test.ts`, six lines of `docs/DECISIONS.md`, and the report `autobuild/reports/TADRS07a.md` (first line `STATUS: BLOCKED`, meaning parked).
- **Green on exactly these files:** `quick tools/kpi/test/ads-bindings.test.ts` (39 tests, typecheck, lint, check), `free`, `scope`; the three selftest commands (0, 0 and 1, as wanted), run again after the last edit.
- **Owed:** the whole `pnpm verify` (not run at all), the gate, the review (Opus, high).
- **For the reviewer to judge:** about 1,370 lines against 770; the selftest's reading is never written; only the first failing history of each finding is kept; no test for the 10-minute limit of a hanging child, for SIGHUP and for building a missing template.

## First steps

1. `git apply autobuild/handoff/TADR/open-07a.patch`. Do not merge `main` before this step is closed.
2. `node autobuild/ab.mjs takeover --lean`, own check-in, `watchdog <id>`, `resume`. Do not start a builder: the code is written.
3. `node autobuild/steps/tadr-checks.mjs start TADRS07a`, with nothing beside it (the whole verify).
4. Set line 1 of the report to `STATUS: DONE`, its second paragraph and the line "The full verify: NOT RUN" to what is then true. Then `autobuild/handoff/TADR/full.sh TADRS07a build` in the background: it waits, adds `Verify: exit 0` only after a green run, and runs the gate. A red of ours goes to a builder; one outside the track by `TADR-common.md`, section 3.
5. Then the review the gate prints. When the step is closed: remove this file and `open-07a.patch`.
