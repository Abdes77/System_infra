STATUS: DONE

# TUI05: merge of main 6e466b920f (174 commits: bundle 9, keeper's repairs 10, TWS9F1) before the acceptance step

Made by the orchestrator, by script. No file under packages, apps, tools, templates or e2e was changed by both sides, but
`packages/i18n/locales/en.json` (joined by git; every text of both sides is there) and `ar-XB.json` (made by `pnpm i18n:test-language`);
every other code file equals main's or the track's. Compared file by file against `origin/main` and the track.
Conflicts, all at the end of a document, both sides kept: ARCHITECTURE, BUILD_REPORT, DECISIONS, KPI_LOG. `autobuild/kpi.json`: main's
reading of K6 (S28 measures it again). `pnpm ai:catalogue` changed nothing; `pnpm-lock.yaml` is main's.
Shell: main 344.24 kB (before 344.25), so no entry in MERGED_KB.
Proof on the merged tree: typecheck, lint, check exit 0. The full verify is the one of TUI05S28, on this tree.
