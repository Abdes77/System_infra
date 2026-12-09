STATUS: DONE

- `STEP_ID` in tools/checks/findings.mjs is now `T[A-Z]{0,3}\d{1,2}[A-Z]?`; comments and both test lists name TSEC1S04 and TFR1S01. `pnpm test tools/checks/test/findings`: 41 passed (the five refused ids are still refused).
- F-17 (high, step TSEC1S04, closedBy packages/server/test/isolation/definer-temp-types.test.ts, whose header already names F-17) added to findings.json and the lock. F-16 was the last id, so F-17 was free.
- 0095_revoke_temp_from_public.sql exists, so F-18 (low, open, reason cites docs/HUMAN_TODO.md item 3.1) is added to both files.
- `node tools/checks/findings.mjs --report --write`, then `--schema`, `--closed TSEC1S04` and `--report` each exit 0. BUILD_REPORT.md was changed only by `--write`.
- `pnpm verify` exits 0 ("verify: ok"). It failed once on a biome format of the test file; I ran biome format and the second run passed.

Deviations: none.
Skipped: none.
