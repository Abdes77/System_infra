STATUS: DONE

- `pnpm verify`: exit 0 ("verify: ok").
- `node tools/checks/report.mjs && node tools/checks/report.mjs --extras`: printed `report: ok` twice, exit 0.
- `pnpm test tools/accept/test`: 34 passed, including the new case "matches a suite id with a colon like any other" (no row gives `no row for suite kpi:jobs`; with a row `| kpi:jobs | ... | pass |` no error). It works in the temporary folder only.
- `tfx1-proof.mjs owned`, `loosen`, `kept` for TFX1S06: all exit 0.
- `git diff --numstat docs/BUILD_REPORT.md`: `1 0`.

Cause and repair (for TFX1S08): docs/acceptance/suites.json had a kpi:jobs reading since T02A but the Suites table of docs/BUILD_REPORT.md had no row for it; the row was added after kpi:fleet (pass, 415.4 s, from KJ1 to KJ3). The checker `tools/checks/report.mjs` was not changed.

For the chain session: run `node tools/checks/report.mjs` in every docs step.

Deviations: none.
Skipped: none.
