STATUS: DONE

TPERFS07 wrote the documents of track TPERF. Every fact comes from the reports TPERFS01 to TPERFS06b (all `done` in `autobuild/state.json`; TPERFS06 is replaced by 06a and 06b), the acceptance records and the code.

Done when:
- No line removed: `git diff HEAD --numstat` shows 0 deletions for `docs/ARCHITECTURE.md` (10 added), `docs/HOWTO.md` (16), `docs/THREAT_MODEL.md` (1), `docs/DECISIONS.md` (1), `autobuild/FABLE_OWED.md` (2) and `docs/BUILD_REPORT.md` (30).
- `docs/BUILD_REPORT.md` ends with `## Final build, track TPERF`: rows `| QPERF.1 |` to `| QPERF.5 |`, the KPI table, `Not verified:`, `For the chain session:`; it names `k3-scoped`, `k4-compare`, `42269c6` and `prune-test-tenants`. K4 p95 is met (TPERFS06b: head median 85 ms, base 68 ms, `at level`, 0.6 s met), so the phrase `0.6 s not met on this machine` is correctly absent. No K1 to K8 or suite verdict cell needed a change.
- `docs/ARCHITECTURE.md` ends with `## Speed and data-loss repairs (track TPERF)` naming `body-members.test.ts`, `scope-index`, `k4-compare.mjs`, `prune-test-tenants.mjs`.
- `docs/HOWTO.md`: three command rows and `## Make a role scope use the record index`; `docs/THREAT_MODEL.md`: one row naming `packages/records/test/scope-index`.
- `autobuild/FABLE_OWED.md`: rows `| TPERF | TPERFS03 |` and `| TPERF | TPERFS06a (review) |`. No `TPERFS03 (review)` or `TPERFS04b (review)` row: both reports say `Changed sensitive files: none`. `docs/DECISIONS.md` ends with a `- TPERFS07:` line.
- `node tools/checks/report.mjs` printed `report: ok`; `pnpm check` printed `check ok: ...` (exit 0).

Deviations: none. TPERFS04a's cause is "none", so the K4 row says that.
Skipped: none.

For autobuild/FINDINGS.md: finding 1 (draft round trip drops `unique`, `onDelete`, `autoNumber`): repaired by TPERFS01, proven by `packages/api-contract/test/body-members.test.ts` and `packages/server/test/procedures/builder-field-round-trip.test.ts` (208 tests over 10 files pass in TPERFS06b).
For autobuild/FINDINGS.md: finding 2 (scoped `orgUnit` reads not served by the index, 2.4 s at 10,000 units): repaired by TPERFS02b, benchmark TPERFS02a, reviewed in TPERFS03; proven by `pnpm kpi:k3 --scoped --gate` (worst p95 144.9 ms against 300 ms, `docs/acceptance/k3-scoped.json`) and `packages/records/test/scope-index`.
For autobuild/FINDINGS.md: finding 3 (K4 p95 1.4 s): no code fault, so no repair; TPERFS04a/04b measured it with `node tools/kpi/k4-compare.mjs --base 42269c6` (cause none; the reading was one run on a loaded machine), and TPERFS06b read this tree at median 85 ms against 68 ms for the base, `at level`, 0.6 s met (`docs/acceptance/k4-vs-base.json`).
For autobuild/FINDINGS.md: finding 4 (pruning never deletes closed test tenants): repaired by TPERFS05, proven by `tools/db/prune-test-tenants.test.ts` (33 tests) and `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (`deleted 0, failed 0, left 0` in TPERFS06b).
