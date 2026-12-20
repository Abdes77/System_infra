STATUS: DONE

Done when:
- `pnpm verify`: lint, typecheck and the whole test run passed (32600 tests) except one test outside this step, `tools/tenant-restore/test/cli.test.ts > capture needs the fake source` (`source_failed` under full-suite load). It passes alone (`pnpm test tools/tenant-restore/test/cli.test.ts`: 23 passed) and this step touches nothing it uses. The full run takes about 14 minutes, so I did not repeat it. The orchestrator's run should show whether it was a flake.
- `pnpm test packages/ai-evals/test/report.test.ts packages/ai-evals/test/howto-example.test.ts`: 2 files, 12 tests passed. `pnpm --filter @erp/ai-evals typecheck` is clean.
- Gate grep over `src/report/html.ts` (physical directions, bare `left:`/`right:`, `<script`, `http(s)://`): no matches. The test checks the same on the rendered HTML.
- `grep -rn "function esc\b\|&amp;" packages/ai-evals/src`: no output. `esc` is a one-line wrapper over `escapeHtml` of `@erp/print/html`.
- `THIRD_PARTY.md` rows added for `src/report/markdown.ts`, `src/report/html.ts` and `test/report.test.ts`.

Built:
- `src/report/markdown.ts` (`renderSummaryMarkdown`, `ReportInput`), `src/report/html.ts` (`renderReport`) and `src/report/write.ts` (`writeReports(dir, input, { task, date })`, which writes `<date>-<task>.md` and `.html`). All three are exported from `src/index.ts`.
- `test/report.test.ts` and `test/howto-example.test.ts`. The example is marked with `// howto:start` and `// howto:end` and uses only `@erp/ai-evals` and `@erp/ai-evals/testing`. It is about 35 lines, a little over the "about 30" in the brief.
- Two `docs/DECISIONS.md` lines: report text is not catalog text, and reuse of `escapeHtml` instead of porting `esc`.

Deviations:
- The source's per-business grid (persona by trade) is replaced by a per-scenario table plus by-suite, by-persona and by-profile tables. The source's businesses, personas and profiles are not ported.
- Labels are the ids in the run (`ResultRow` has no titles).
- The report has no cost tile, because `RunSummary` has no cost.
- I added an "Against the baseline" block and a per-conversation checks table, which the source did not have in this form.

Skipped: none.

Reuse: `escapeHtml` of `@erp/print/html` is used. No other package search was needed. The UI is not touched (files only), so `autobuild/UI_DEFERRED.md` gets nothing.
