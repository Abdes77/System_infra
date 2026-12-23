STATUS: DONE

# TEVLS01 · Rule-14 decision, package skeleton, ports, scenario and transcript types, checks registered

Attempt 2. Kept the earlier attempt's work, which was sound. Before and after `pnpm verify` I
checked that the protected paths (frozen contract folders, `docs/contracts`,
`tools/contract-*.json`, `CLAUDE.md`, `docs/{REQUIREMENTS,OPEN_QUESTIONS,README}.md`,
`docs/plan`, `docs/design`, `autobuild/{archive,specs}`, `e2e`, `playwright*.ts`,
`vitest.config.ts`) have no changes: `git status --short <those paths>` prints nothing. This
attempt ran no formatter or other command that writes across the repository.

## Done when

- `pnpm verify` exits 0. I ran it once, last, in full:
  `verify: pnpm typecheck ok in 66.6 s`, `verify: pnpm lint ok in 8.8 s`,
  `selftest: imports/ai-evals-db fails as expected`, `selftest: imports/ai-evals-server fails as expected`,
  `verify: pnpm test ok in 833.0 s`, `verify: ok in 833.2 s`, `EXIT 0`.
- `pnpm test packages/ai-evals/test/imports.test.ts packages/ai-evals/test/ports.test.ts`:
  `Test Files  2 passed (2)`, `Tests  23 passed (23)`.
  `pnpm --filter @erp/ai-evals typecheck` (`tsc --noEmit`) also passes with no errors.
- `test/imports.test.ts` checks two things:
  - Every specifier in every `src` file is either a relative path that stays inside `src` or one of `ai`, `zod`, `@erp/print/html`, `node:fs/promises`, `node:path`. Dynamic imports and `require` are also caught. Cases cover what is refused: `@erp/server`, `@erp/db`, `@erp/print`, `@erp/print/email`, `@ai-sdk/anthropic`, `ai/internal`, `node:fs`, `node:https`, paths that leave `src`, absolute paths.
  - Every `test/**/*.test.ts` starts with `// @vitest-environment node`.
- `test/ports.test.ts` covers:
  - `fixedClock`: start, step, `advance`, invalid start. `systemClock` too.
  - `scriptedModel`: order, `object`/`usage`, kept inputs, scripted error, no turn left, aborted signal. A type test shows that a function shaped like `askModel` (the `AskModelInput`/`ModelTurn` shapes of model.ts) can be assigned to `ModelPort['turn']` with no wrapper.
  - `scriptedBot`: order, copied conversation, empty reply after the script ends, error.
  - `failureClass` for each class, with AI SDK errors built by their constructors and no network:
    - config: `EvalConfigError`, `LoadAPIKeyError`
    - judge: `JudgeError`, `NoObjectGeneratedError`
    - serving: `APICallError`, `RetryError`
    - timeout: `EvalAbortError`, AbortError/TimeoutError
    - harness: anything else
  - `failureMessage` never carries the request body, response body or prompt text.
- `grep -c '^- TEVLS01:' docs/DECISIONS.md` gives `5` (4 or more). Each quoted phrase greps once:
  - `"reuse existing askModel model adapter instead of port"` → 1
  - `"reuse existing AI SDK retries (maxRetries inside askModel) instead of port"` → 1
- `THIRD_PARTY.md` has one row per ported file, each with the source URL and branch, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, licence "owner's own code", and the changes made:
  - `src/errors.ts`
  - `src/types.ts`
  - `src/simulate/transcript.ts`
  - `src/testing/models.ts`
  - `src/testing/transcripts.ts`

  `src/ports.ts`, `src/testing/demo.ts` and the index files are new code, so they have no row.

## What was built

- `packages/ai-evals` (`@erp/ai-evals`) is a pure package: no database, no network, no `@erp/server` or `@erp/db`.
  - Exports `.` and `./testing`. Dependencies: `ai`, `zod`, `@erp/print`.
  - `ports.ts`, `errors.ts`, `types.ts`, `simulate/transcript.ts`, and `testing/{models,transcripts,demo,index}.ts`.
- Registered in the checks:
  - `tools/checks/layout.mjs` has `ai-evals`.
  - `.dependency-cruiser.cjs` has the folder, allows only `print` subpath `html`, and lists the package in `serverOnly`.
  - Two import fixtures: `ai-evals-server` and `ai-evals-db`.
- `pnpm-lock.yaml` was updated by `pnpm install`.

Rule 14: the search was done during planning (17 December 2026) and recorded as the brief asked. I did not repeat it. Rule 15: I checked main first. The package reuses `askModel` and the AI SDK's retries instead of porting the source's model client and `withRetries`; this is recorded in DECISIONS.

Deviations:
- Some domain-free shapes were left open by the brief. The choices are recorded in a fifth `- TEVLS01:` line in DECISIONS:
  - `Suite.context` is plain text.
  - The transcript's bot entry names its turn result `status`, so `outcome` always means the bot's decision.
  - A bot failure is recorded as an `error` event and end reason.
  - `fixedClock` has `advance(ms)`.
  - `failureClass` maps `LoadAPIKeyError` to config and AbortError/TimeoutError to timeout.
- Besides the brief's names, `index.ts` also exports some helpers: `addUsage`, `usageOf`, `NO_USAGE`, `DEMO_SUITE`/`DEMO_PROFILE`/`DEMO_PERSONA`, and the supporting types.

Skipped: none. No live check exists in this step, and no model is called anywhere, tests included.

UI deferred: none. This step has no screen.
