STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 650.4 s").
- Plan checks 1 to 10 of TOBXS06 (run one by one with bash): all exit 0 (runbook readiness and limiter sections, architecture section, HOWTO section, BUILD_REPORT section, eight THIRD_PARTY rows with the commit, DECISIONS TOBX lines, `node tools/checks/owner-docs.mjs && pnpm check:licences` ("licences ok: 770 packages"), no removed line, no code change).

Added: `docs/RUNBOOK.md` (readiness and 429 sections after "Where the error reports are"), `docs/ARCHITECTURE.md` (section at the end), `docs/HOWTO.md` (after "Add an inbox channel"), `docs/BUILD_REPORT.md` (Final build, track TOBX). THIRD_PARTY.md already had all eight rows with the commit, and DECISIONS already had the TOBX section; neither was changed. No DECISIONS line added.

Deviations: in the build report the readings of suites verify, test:e2e and check:selftest are "not measured": their entries in docs/acceptance/suites.json (17:36, 18:08, 18:09 UTC) are older than the TOBXS05 commit (18:10:24 UTC), so by the brief's rule they do not count. kpi:k1 (18:10:24.097Z) counts: 0 leaks over 1498 cases. The gate's accept:run after TOBXS05 should refresh them. TOBXS05 is `done` in state.json, so its row is `done`. No FABLE_OWED line for TOBX exists.

Skipped: none.
