# Plan review of track TEVL (17 December 2026)

One round, three read-only critics in parallel, all `opus` at `high` (owner: reviews on Opus at high, never Fable): completeness and architecture, step design, model/effort/cost. The planning agent applied every MUST and the SHOULDs listed below; a second round was not needed (all MUSTs closed, plan valid).

## Outcome

- Live model path: `askModel` (packages/server/src/adapters/model.ts) extended additively (optional structured output, maxOutputTokens, signal) in new step TEVLS01b; the package ships no own model adapter (design M4, TEVL2 Q37.117).
- Splits: TEVLS03b (calibration, probes), TEVLS04b (verdict, baseline, CLI, KE2), TEVLS04c (reports).
- `@erp/print/html` `escapeHtml` reused instead of a ported escaper.
- All reviews opus/high; TEVLS02 opus/high; TEVLS06 sonnet/high with skip_verify; models haiku/sonnet/opus; max_attempts 4 (CHAIN.md).
- Not applied: max_attempts 3 (CHAIN fixes 4); testing/verdicts.ts stays in TEVLS03 (imported by judge/score tests); retry test of the dropped adapter; KE1 uses real time because it is the 30 s measurement.

## Findings (verbatim, round 1)


## Critic: model, effort and cost (opus high)
1. MUST TEVLS05 review opus/medium -> opus/high (owner rule: reviews on Opus at high); fix `why`.
2. MUST TEVLS06 review -> opus/high; brief tells the reviewer not to run accept:run itself (the gate repeats it).
3. MUST TEVLS07 review -> opus/high; update `why`.
4. MUST TEVLS02 build opus/medium -> opus/high (porting with adaptation: structured Output.object move with stand-in fallback, driver state machine with clock/turn limit/AbortSignal ceiling/bot-error end reasons, demo world KE1 depends on).
5. SHOULD plan.max_attempts 4 -> 3 (top tier opus; attempt 4 repeats attempt 3). NOTE from orchestrator: CHAIN.md fixes max_attempts at 4 — KEEP 4, do not apply this one.
6. SHOULD TEVLS06 add "skip_verify": true (accept:run --only verify already verifies); drop "`pnpm verify` exits 0" from its Done-when — only if ab.mjs supports skip_verify; check.
7. SHOULD TEVLS06 opus/medium -> sonnet/high (records only; long waits).
8. SHOULD all briefs: while iterating run `pnpm --filter @erp/ai-evals typecheck`, `pnpm test packages/ai-evals` and the step's checks; run `pnpm verify` once, last.
9. SHOULD TEVLS01 `why` wrongly says TEVLS02 and TEVLS03 run in parallel (ab.mjs runs steps one at a time); correct the reason.
10. SHOULD TEVLS03 (if kept as one step) add "build and test in this order: checks, rubric, judge, score, calibration".
11. SHOULD TEVLS04: KE1 suite test must not depend on real time beyond the stand-ins; ceiling and retry tests use fixedClock or a short injected ceiling, not real 120 s defaults.

## Critic: step design (opus high)
1. MUST TEVLS03 too big (~2,700 source lines + 1,420 test lines + judge rewrite). Move calibrate.ts, probes.ts, testing/verdicts.ts and calibrate.test.ts into a new step TEVLS03b (opus high, depends on TEVLS03, before TEVLS04, covers Q37.107).
2. MUST TEVLS03 asks GENERIC_PROBES "on the demo world", but that is TEVLS02's test fixture `test/fixtures/demo.ts` which src cannot import. Build the probes from TEVLS01's `demoScenario()` in `src/testing`. Say calibrate.test.ts cases importing `main` from `../cli` and `mockModels` from `run/models` are dropped, and `withRetries` in calibrate.ts is replaced by the port's `maxRetries`.
3. MUST TEVLS01 leaves the criterion type open (source `Criterion` = `typeof CRITERIA[number]` used by summary, baseline, markdown, score). Pin `CriterionId = string`, every per-criterion map comes from `rubric.criteria`, no CRITERIA constant. Better: move grade types (Criterion, Rubric, Thresholds, JudgeResult, GradeFailure, ScenarioGrade) into a TEVLS03-owned `src/grade/types.ts`. In TEVLS04 state summarizeRun, aggregateScenarios and compareBaseline take `rubric`.
4. MUST TEVLS06: `tools/checks/kpi-log.mjs` reads the third column (Date | Step | KPI | Reading | Note), not the first; fix. `autobuild/kpi.json` is not written by any command for KE1/KE2/KEB: say the builder writes those entries, or drop the line.
5. MUST TEVLS05/06/07 reviews -> opus/high (same as cost critic 1-3).
6. SHOULD TEVLS04 too big: split. TEVLS04 keeps runner, summary, files and suite.test (KE1); a new step after it takes verdict, baseline, cli and baseline.test (KE2).
7. SHOULD TEVLS04: name a target for the types of `SRC/run/store.ts` (`ResultRow`, `ErrorRow`, `RunManifest`, `TranscriptFile`, `rowKey`), e.g. `src/run/rows.ts`, and say which `RunResult` fields replace `RunManifest`, so TEVLS04b does not guess.
8. SHOULD TEVLS04/TEVLS05 conflict: say in both that replaying a conversation after a serving/judge failure is allowed (Q37.105); only retries of single model calls and backoff must come from the AI SDK.
9. SHOULD TEVLS04 CLI test: name one command, e.g. `spawnSync(process.execPath, ['--import','tsx','packages/ai-evals/src/cli.ts','compare',run,base], {cwd: repoRoot})`, asserting status 0, 1 and 2.
10. SHOULD TEVLS05/TEVLS06 diff against `$(git merge-base origin/main HEAD)`, not the tip of origin/main (other tracks merge into main meanwhile), both in checks and briefs.
11. SHOULD add `vitest.config.ts` to `protect` of TEVLS01-05; TEVLS01's `test/imports.test.ts` asserts every `test/**/*.test.ts` starts with `// @vitest-environment node`.
12. SHOULD domain grep: use `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` and add it to plan.json `checks` of TEVLS02/03. TEVLS02 says "four ported source files" but lists five.
13. SHOULD TEVLS01 import fixture paths: `tools/checks/fixtures/imports/ai-evals-server/packages/ai-evals/src/index.ts` and the matching `-db` path (like `jobs-server`). AI SDK retry test: `maxRetries: 1` to keep the 30 s target.
14. SHOULD all steps: drop `checks` that `pnpm verify` already runs (pnpm check covers layout, pins, licences, imports, no-crm-code, logical-css, egress-only, selftest; pnpm test includes packages/ai-evals). Keep targeted test files, greps, and checks not in `tools/checks/index.json` (findings, kpi-log, accept:run).
15. SHOULD TEVLS07 HOWTO example: add a check that greps every identifier the example uses in `packages/ai-evals/src/index.ts`, or move the example into a test in TEVLS04b and quote it.

## Critic: completeness and architecture (opus high)
1. MUST TEVLS01 live model path conflicts with design M4, rule 14, the 14 Dec change ("the ports to our model adapter") and TEVL2 Q37.117 ("--live uses the platform adapter"). ORCHESTRATOR DECISION: take option (a): additively extend `AskModelInput` in `packages/server/src/adapters/model.ts` with optional `output` (AI SDK `Output.object`) and optional `maxOutputTokens` (default stays 1,024; mock path keeps working; tests in packages/server for the new options with the mock/`ai/test` only, no live key). `ModelPort` is shaped so `askModel` binds to it (structurally, or a thin binding where imports allow — server must not be imported by the package); the package ships NO own live adapter (`aiSdkModelPort` dropped). DECISIONS line "reuse existing askModel model adapter instead of port" (and of an own adapter). Keep the package's own dependencies minimal (decide whether `ai` is still needed there at all; tests can use stand-ins). Note this step now touches `packages/server` (adapter only; not tenant isolation, sign-in or permissions) — say so, and keep the change additive.
2. MUST TEVLS04b HTML escaper duplicates `@erp/print/html` `escapeHtml` (pure). TEVLS01 allows `@erp/print/html` for `packages/ai-evals` in the dependency rules / imports test; TEVLS04b reuses it; DECISIONS "reuse existing escapeHtml instead of port". (Verify `print/src/html/*` is pure first; if not, DECISIONS line giving the reason.)
3. MUST TEVLS03 GENERIC_PROBES on demo world (same as step-design 2).
4. SHOULD TEVLS04b: `pnpm check:logical-css` does not cover `src/report/html.ts`; report.test.ts asserts the rendered HTML has none of `(margin|padding|border)-(left|right)`, `text-align:\s*(left|right)`, `(^|[^-\w])(left|right)\s*:`; same grep in plan.json checks; correct the brief's claim.
5. SHOULD TEVLS06: time the whole `pnpm test packages/ai-evals` (≤ 30 s, Q37.108), not only the 20-scenario test. kpi.json claim (same as step-design 4).
6. SHOULD domain grep in checks (same as step-design 12).
7. SHOULD TEVLS02 "five" files (same as step-design 12).
8. SHOULD TEVLS07: require ARCHITECTURE section 2 inserted lines `ai-evals -> (none)` (or what it imports) plus a bullet; insertions only.
9. SHOULD TEVLS04 writes DECISIONS line "conversation replay (Q37.105) is not a model-call retry; retries and backoff only AI SDK maxRetries"; TEVLS05 §1 cites it (with step-design 8).
10. SHOULD TEVLS05 §5 duplicates list: add `@erp/print/html` escapeHtml, model.ts tool/message mapping, and (if T13C/chain B reached main) `packages/server/test/ai-eval/`; reviewer runs `git log origin/main` for T13C first.
11. SHOULD TEVLS01: tsconfig include `["src","test"]` like packages/einvoice; full import-fixture paths; note that `layout.mjs`, `.dependency-cruiser.cjs`, `THIRD_PARTY.md`, root `package.json` are also edited by TKNW, TSET, TWEM — merge conflicts keep both sides.

## Orchestrator decisions on conflicts
- max_attempts stays 4 (CHAIN.md fixes it). Models stay haiku/sonnet/opus. No Fable anywhere.
- Accept the splits: TEVLS03b (calibration, probes, verdicts) and a TEVLS04 split (runner/summary/files/KE1 vs verdict/baseline/cli/KE2). Pick ids that `ab.mjs validate` accepts.
- TEVLS06 skip_verify only if ab.mjs supports it (check); else leave verify on.
- All reviews opus/high. TEVLS02 build opus/high. TEVLS06 build may go to sonnet/high.
