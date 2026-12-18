STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 849.5 s").
- Headings: `## AI evaluation toolkit (track TEVL)` (docs/ARCHITECTURE.md, end), `## Evaluate an AI feature with @erp/ai-evals` (docs/HOWTO.md), `## Final build, track TEVL` (docs/BUILD_REPORT.md) added at the end of each file. HOWTO names `packages/ai-evals/test/howto-example.test.ts` and quotes the lines between `// howto:start` and `// howto:end` (indentation removed). ARCHITECTURE section 2 got one layout line (`ai-evals -> print (/html only)`) and one bullet, as insertions.
- THIRD_PARTY.md: rows exist for every ported file, including matrix.ts, judge.ts, baseline.ts, calibrate.ts, html.ts (checked against the source tree `packages/evals`). No row added: the remaining files (`ports.ts`, `redact.ts`, `cli.ts`, `run/files.ts`, `report/write.ts`, `testing/demo.ts`, `testing/index.ts`, `src/index.ts`, and the tests `ports`, `imports`, `files`, `verdict`, `suite`, `ask-model-binding`, `howto-example`) have no counterpart in the source and are new code. `pnpm check:licences` passes inside verify.
- `node tools/checks/owner-docs.mjs`: "owner-docs ok", exit 0.
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/BUILD_REPORT.md docs/DECISIONS.md`: 20/0, 43/0, 21/0 and no change for DECISIONS (0 removed lines everywhere).

Deviations: docs/DECISIONS.md unchanged: the TEVLS01 lines already hold the "reuse existing ... instead of port" entries (askModel, AI SDK retries, not-ported list). The rule-14 search of TEVLS01 is summarised in BUILD_REPORT.

Skipped: nothing (no live check in this track).
