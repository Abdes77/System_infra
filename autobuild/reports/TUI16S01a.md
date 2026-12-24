STATUS: DONE

TUI16S01a: the limits fit again, the AI action tests remove their staff member, and `pnpm verify` is green.

Verify: exit 0 in 2527 s

## Done when

- `pnpm verify` exits 0: MET. The first and only full run, in the background with nothing beside it. "Test Files 2114 passed | 33 skipped (2147); Tests 83830 passed | 62 skipped (83892)"; "verify: ok in 2526.3 s".
- `pnpm test tools/accept/test`: MET. "Test Files 1 passed (1), Tests 36 passed (36)".
- `node autobuild/steps/tui16-checks.mjs limits 4dc8235d3`: MET. "tui16-checks limits: core 12600 of 12600 s, all 16120 of 16200 s".
- `pnpm test packages/server/test/support/staff-member.test.ts packages/server/test/ai/actions.test.ts`: MET. "Test Files 2 passed (2), Tests 76 passed (76)". `pnpm exec biome check` on actions.test.ts: no findings.
- `docs/DECISIONS.md` has `## Final build, track TUI16` with the TUI16S01 and TUI16S01a lines; `autobuild/FINDINGS.md` has both findings (SAML entry test; rehearse:split 502): MET.

## What changed

- From `autobuild/failed/TUI16S01.patch`, applied cleanly with `git apply --include` for these four files: `tools/accept/suites.json` (`rehearse:split` 600 to 560), `docs/acceptance/suites.json` (reading 283.9 s, pass), `docs/DECISIONS.md` (heading and line), `docs/KPI_LOG.md` (two KS1 rows of TUI16S01). The rehearsal was not run again in this step.
- `packages/server/test/ai/actions.test.ts`: the import of `removeSupportStaff` and `afterAll(removeSupportStaff);`.
- `docs/DECISIONS.md`: the TUI16S01a line. `autobuild/FINDINGS.md`: two lines.

Deviations: the verify run took 2,527 s (about 42 minutes), longer than the 35 to 40 the brief expects; it was within the 3,600 s given.

Skipped: none.

Search for existing code: not applicable (no new code).
