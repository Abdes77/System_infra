STATUS: DONE

# TSEC1S07 · Documents: security section, definer-function how-to, runbook

- `pnpm verify`: `verify: ok`, exit 0 (10510 passed). `node tools/checks/findings.mjs --schema`: `findings ok`; `node tools/checks/runbook.mjs`: `runbook ok: docs/RUNBOOK.md has 8 sections`.
- `docs/ARCHITECTURE.md`: new `## 21. Definer functions and the caller's session (track TSEC1)` at the end (finding, rules 1 and 2a to 2j, the two 0090 files with 23 and 2 functions, guards, TEMP, limits); the sentence `(section 21)` added as new lines at the end of the first paragraph under "Narrow functions".
- `docs/HOWTO.md`: `## How to add a definer function` (8 steps, sql example).
- `docs/RUNBOOK.md`: `## Temporary objects are off for the app roles` (0095 exists, so TEMP was revoked).
- `docs/THREAT_MODEL.md`: one row `| Client database role to definer functions (track TSEC1) |`, proof with the three test paths.
- `git diff --numstat HEAD -- docs`: 62/57/18/1 added, 0 removed. `git status --short`: only the four docs (and the orchestrator's `autobuild/state.json`, modified before).
- Reviewer's recipe: the example, with `tsec1_doc` instead of `platform_api`, created in `erp_test` as local superuser; `pnpm test packages/db/test/security/definer-functions.test.ts` passed (3 tests); schema dropped.

Deviations: the sentence under "Narrow functions" is added as new lines after the paragraph's last line, because appending to that line would count as a removed line. The example sums `usage_daily.value` (the column's real name). The F-18 open finding (isolation:probe does not read TEMP) is named in the limits.
Skipped: none.
