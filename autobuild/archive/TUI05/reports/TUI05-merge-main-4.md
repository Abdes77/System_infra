STATUS: DONE

# TUI05: closing merge of main 13d894911d (keeper's repairs 14, TAS5, TS7B, TIMPVH and others)

Made by the orchestrator, by script. Conflicts: ARCHITECTURE, BUILD_REPORT, DECISIONS, KPI_LOG, THREAT_MODEL (both sides kept, at the end);
`en.json` joined key by key against the base (4,552 of the base, 4,979 here, 4,675 on main, 5,102 joined; no key changed by both, none lost);
`ar-XB.json` generated; `docs/acceptance/suites.json` and `autobuild/kpi.json` main's; `tools/accept/suites.json` main's with the larger floor of
`test:a11y` (58). Code changed by both sides and joined by git: `packages/config/src/index.ts`, `packages/i18n/src/init.ts`,
`packages/runtime/src/data/RuntimeDataProvider.tsx`, two tests: main only added lines there. Typecheck, lint, check exit 0.

## Once more: main 18e051dd6d (pull request 234), 30 December

No code file was changed by both sides but the two text catalogs (joined by git, `ar-XB.json` generated). Five documents kept both sides at the end.
Typecheck, lint, check exit 0; packages/i18n, server/test/share and server/test/assistant: 2,044 passed.

## Main 79c123d8e2 (pull request 292, tests only), 30 December

No file changed by both sides, no conflict; the count baseline is main's (it guards against lost tests, added ones are only listed).
Typecheck, lint, check exit 0; tools/test, tools/db, server/test/sites/door: 656 passed.
