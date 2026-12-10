STATUS: DONE

Documents written in added lines only (`git diff --numstat HEAD`: 0 removed lines in every changed file).

- `pnpm verify`: exit 0 (`verify: ok`, 534 s).
- `docs/BUILD_REPORT.md`: last heading is `## Final build, track TFX2` (steps table, seven-test table with "20 runs in a row" from `.tmp/tfx2-accept-*.log`, command table, `Not verified`, `Left to the chain session`, `generated.test.ts`, TFX2S04).
- `docs/DECISIONS.md`: seven `- TFX2S05:` lines naming queue-tables, support-signin, corpus-browser and generated.test.ts.
- `autobuild/FABLE_OWED.md`: two rows (TFX2S01, TFX2S02) from `sensitive`.
- `docs/HOWTO.md`: new section "Write a test that runs beside the whole suite" (S01, S02, S03 say `Generalises: yes`), four rules ending `(track TFX2)`.
- `docs/ARCHITECTURE.md`: three added lines (jobs queue section, formulas 6a, email section). `docs/FORMULAS.md`: one added line on `EvalContext.clock`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S05 && ... sensitive --owed && ... flaky --report`: exit 0.
- `node tools/checks/report.mjs`, `--extras`, `node tools/checks/findings.mjs --report`: exit 0.

Deviations: none. No `flaky_checks` entries exist, so no "KFX2.2 missed" line.

Skipped: nothing.
