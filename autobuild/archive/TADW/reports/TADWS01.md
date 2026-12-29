STATUS: DONE

Verify: exit 0 in 1279.3 s (1,384 test files passed and 26 skipped of 1,410; 50,482 tests passed, 46 skipped, 0 failed of 50,528)

That full `pnpm verify` was made once, by the first builder of this step (attempt 1), after the merge
297d5302 of f087b06e. Attempt 3, which wrote this report, did not run it again: it changed no file
outside `autobuild/`, and the tree hash of the gate note, computed again, is still that of the run.

## Done when

1. `pnpm test packages/ads-text` passes; `pnpm install --frozen-lockfile` exits 0. Both run in attempt 3.
   - `pnpm install --frozen-lockfile`: `Lockfile is up to date, resolution step is skipped`, exit 0.
   - `pnpm test packages/ads-text`: `Test Files 2 passed (2)`, `Tests 44 passed (44)`, exit 0.
2. The three check phases exit 0. All run in attempt 3.
   - `node tools/verify.mjs --only typecheck`: `verify: ok in 0.5 s` (so short a time means turbo's cache
     answered; the full run took 44.6 s for this phase).
   - `node tools/verify.mjs --only lint`: `verify: ok in 3.6 s`.
   - `node tools/verify.mjs --only check`: `verify: ok in 69.8 s`.
3. The report has the confirmed table: see "Reuse:" below.
4. The full `pnpm verify` of the gate note.
   - The run's log `.tmp/tadw-verify.log` ends with `verify: pnpm test ok in 1279.2 s`, `verify: ok in 1279.3 s`.
   - The gate note's hash command, run in attempt 3, gives `145c2a35673894d0c0bf7519095a595ddb462b2d`, and
     `.tmp/tadw-proof/145c2a35673894d0c0bf7519095a595ddb462b2d.json` exists.
   - That file, read in attempt 3: `success` true, 0 failed suites, 0 failed tests, and
     `packages/ads-text/test/imports.test.ts` passed (13 tests), `rules.test.ts` passed (31 tests).

docs/DECISIONS.md has the heading `## Final build, track TADW` at its end with four `- TADWS01:` lines.

## What exists now

- `packages/ads-text`: `src/types.ts` (the ten types, compared in attempt 3 with design 14.7: same
  members, only the line breaks differ), `src/index.ts` (type exports by name, no stub), `package.json`,
  `tsconfig.json`.
- `test/imports.test.ts`: the import rule, the entry and the dependencies, with samples that must be refused.
- `test/rule-schema.ts` and `test/rules.test.ts`: the strict schema of `TextRule` and `ruleFileProblems`,
  over `src/rules/*.json` (none yet) and over a sample for each rule of Q41.302.
- One added entry in each shared file the brief names, `packages/server/package.json`, and the lockfile.

## Reuse:

Each row was looked up in the code; paths are written in full, and corrections are marked.

| Need | Existing code or package |
| --- | --- |
| One model call with a structured answer, routes, refusals, timeouts | `askModel` of packages/server/src/adapters/model.ts (AI SDK `ai` with `@ai-sdk/anthropic`; `output`, `route`, `timeoutMs`, stop `refusal`); no own harness |
| Task row, route, usage figures, allowance, usage write | in packages/server/src: `ai/tasks.ts` (`AI_TASKS`, `AI_TASK_SETTINGS`), `ai/route.ts` (`routeOf`), `ai/usage.ts` (`countModelUsage`), `ai-limit.ts` (`countDaily`), `usage.ts` (`UsageCounters`, `writeUsage`). Note: `auth/router.ts` exports another `routeOf`; the one meant is in `ai/route.ts` |
| The tenant's features, stage and limits | `runtimeReader` of packages/server/src/middleware/tenant-state.ts |
| Pattern of a bounded call with test hooks | packages/server/src: `knowledge/model.ts` (`askForFacts`), `knowledge/extract.ts` (`extractHooks`), `inbox/ai/model.ts` (`inboxModelTurn`, `inboxModelHooks`) |
| Wide characters | `get-east-asian-width` 1.7.0 (MIT), the only runtime dependency |
| Emoji, joined characters, scripts, normalising | built into JavaScript: `Intl.Segmenter`, `\p{…}` patterns, `String.normalize` |
| Shape checks | `zod` 4.6.7 (catalog); a development dependency in this package |
| Pure package and its import test | `packages/knowledge`, `packages/country-packs` |
| Evaluation reports and arguments | `buildRow`, `reportName`, `cellOverrides` of packages/server/test/ai-eval/cli.ts and `parseEvalArgs` of `args.ts` beside it (corrected: the folder is under `packages/server`, there is no `test/ai-eval` at the root) |
| KPI run and record | tools/kpi/suite.mjs (`runSuite`), `lib.mjs` (`record`), `logRow` and `stepTag` of `k3.mjs`; shape of `ai.mjs` |
| Generated cases | an own seeded generator in the test; `fast-check` is not in the catalog of pnpm-workspace.yaml nor in any package.json |

Nothing to port: design 13.1 says the owner's customer-support repository has no advertising code
(taken from the design; the repository was not opened).

Search (rule 14): none beyond the brief, which already names the one generic piece, `get-east-asian-width`.
No file was copied, so `THIRD_PARTY.md` has no new row.

## Deviations:

- The full `pnpm verify` counted here is attempt 1's, as said at the top.
- The schema refuses a little more than Q41.302 asks: a blank or padded word, an empty `platforms`,
  `languages` or `categories` list, `min` above `max`, `advisedChars` above `chars`. Recorded in
  docs/DECISIONS.md, with what counts as a pattern in a word.

## Skipped:

None: the step has no live check. The 46 skipped tests of the full run are not in this package.

## Earlier attempts

Attempt 1 failed its gate because the orchestrator's merge 297d5302 came in during the step. Attempt 2
failed only on the form of the `Verify:` line. Attempt 3 changed only this report.
