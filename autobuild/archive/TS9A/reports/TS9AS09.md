STATUS: DONE

# TS9AS09: documents of track TS9A

Added lines in `docs/ARCHITECTURE.md` (section "Reporting copy (track TS9A)" and the four variables in section 18), `docs/RUNBOOK.md` ("Reporting copy"), `docs/HOWTO.md` ("Make a heavy read use the reporting copy"), `docs/HUMAN_TODO.md` (2.TS9A-1, 5.TS9A-1, 9.TS9A-1, 9.TS9A-2) and `docs/BUILD_REPORT.md` ("Final build, track TS9A" and the suite row `test:replica`). In `autobuild/FABLE_OWED.md` only the last cell of the six `| TS9A |` rows changed.

Verify: exit 0 in 1087 s (1535 test files passed, 26 skipped; 59311 tests passed, 48 skipped). Run once with `pnpm verify` to its end, after all document edits, following `prune-test-tenants --all`. It is over the old 1000 s limit, which the brief says no longer applies.

## Done when

- `pnpm verify` exits 0: the line above (`verify: ok in 1087.0 s`).
- `git diff --numstat HEAD -- docs` shows no removed line: ARCHITECTURE 113 0, BUILD_REPORT 73 0, HOWTO 32 0, HUMAN_TODO 25 0, RUNBOOK 66 0.
- No `| TS9A |` row says `filled at review`: the plan's grep check exits 0.
- The sections and lines exist with the names the plan's checks look for: those checks exit 0, the full-run reader included (`full run after the last code change: 59311 passed, 0 failed`). `node tools/db/ensure.mjs`, `pnpm lint` and `pnpm check` exit 0.
- `node tools/checks/findings.mjs --report` exits 0 (`findings ok`).
- `node tools/checks/report.mjs` names nothing of this track; its one line is `no row for suite kpi:ai`.
- No standby is left running (`replica: not running`).

## For the chain session

- `node tools/checks/report.mjs` fails on `no row for suite kpi:ai`, a suite of another track. Not repaired (CHAIN.md rule 7). It no longer names `views-resolve`, which the brief expected.
- The `FABLE_OWED.md` and `BUILD_REPORT.md` wording "done on Fable at high after the merge" is the brief's. No file of the repository that I read states which model ran TS9AMERGE, and the review commit d2bd47b12 carries the plan's fixed trailer "Claude Opus 5.6". Confirm the model before those second looks are dropped from the Fable pass.

Deviations:
- The HUMAN_TODO line of design section 8 is written with the status line's present form (`usable=yes`, `lag=unknown` for the design's `usable yes`, `lag unknown`), as the brief asks ("with the commands as they are now"), plus the sentence about a promoted standby. 9.TS9A-2 is the `pg_control_system()` check the brief's merge section asks for.
- No `pnpm test:replica` line was added to HUMAN_TODO section 9: KR1 ran and passed (TS9AS08a).
- The `test:replica` suite row carries the reading of `docs/acceptance/suites.json` (22.5 s).
- RUNBOOK also says that a hosted `pnpm db:reporting status` needs `PLATFORM_DATABASE_URL` in the shell, because `commandEnv` otherwise uses the local development database.

Skipped: none. The checks on a hosted replica are the new HUMAN_TODO items.

Searched or used (rule 14): nothing to search; this step writes no code.
