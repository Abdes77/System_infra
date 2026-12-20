# TEVLS01 · Rule-14 decision, package skeleton, ports, scenario and transcript types, checks registered

## Outcome

`packages/ai-evals` (`@erp/ai-evals`) exists as a pure package (no database, no network, no
`@erp/server` or `@erp/db` import), registered in the layout and import checks, with the ports
and the scenario and transcript types the later steps build against. The model is an injected
`ModelPort` shaped so that the platform adapter `askModel` (`packages/server/src/adapters/model.ts`,
built on the AI SDK `ai` + `@ai-sdk/anthropic`) binds to it directly: `{ label: 'askModel', turn:
askModel }`. The package ships **no live model adapter of its own** and never calls a model itself;
model calls, retries and structured output come from the AI SDK through `askModel` (builder rule 14,
owner 14 December 2026; TEVLS01b adds the structured output to `askModel`, additively).

**The rule-14 search is done (planning, 17 December 2026); record it, do not repeat it.** Write
these four lines at the end of `docs/DECISIONS.md`, each a list item starting `- TEVLS01: ` on one
line; lines 2 and 3 contain the quoted phrase verbatim (the gate greps it):

1. Evaluation libraries checked on npm; none fits a pure package with an injected model port,
   stand-ins and no network, so the ported design stays, smaller: `autoevals` 0.6.2 (MIT; its LLM
   scorers need the `openai` client), `vitest-evals` 0.19.0 (Apache-2.0; Vitest-only test
   authoring, peer `ai` below 7, report is a served React app), `evalite` 0.19.0 (no licence field
   on npm; fastify, better-sqlite3, `@vitest/runner` 4, a UI server), `promptfoo` 0.128.0 (MIT; its
   own provider layer and CLI with express, socket.io, undici, openai: a second AI harness),
   `openevals` 0.2.3 and `agentevals` 0.0.7 (LangChain stack), `@mastra/evals` 1.10.14 (Apache-2.0;
   needs `@mastra/core`). `experimental_decide` of `ai` 7 was considered for rubric scores and not
   used: experimental, and its answers carry no reasons or evidence quotes, which the judge needs.
2. "reuse existing askModel model adapter instead of port" of the source's `@repo/ai` client
   (`callModel`, `createAnthropicModelClient`, `createOfflineModelClient`), `simulate/calls.ts`,
   `run/models.ts`, and instead of an adapter of the package's own; the `ModelPort` keeps the field
   names of `AskModelInput` and `ModelTurn`.
3. "reuse existing AI SDK retries (maxRetries inside askModel) instead of port" of `withRetries` of
   `run/retry.ts`; the package keeps `ai` as a dependency only to classify AI SDK errors
   (`APICallError.isInstance`, `RetryError.isInstance`, `NoObjectGeneratedError.isInstance`).
4. Not ported (spec): `run/store.ts`, `cli.ts`, `sandbox/sandbox.ts`, `fixtures/*`,
   `scenarios/{personas,profiles}.ts` (TEVL2).

## Port source

Owner's repository (builder rule 15), clone at `/tmp/claude-0/s/638823647961/scratchpad/cs`
(`git -C <dir> rev-parse HEAD` must print `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if the
folder is gone: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
then check out that commit; if git cannot reach GitHub, read files with
`gh api repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1`).
`SRC` below is `packages/evals/src` there. Rule 15: check `main` first; port only what is missing.

## Read

- `packages/server/src/adapters/model.ts` (the shapes `ModelPort` must accept and return)
- `SRC/scenarios/types.ts`, `SRC/simulate/transcript.ts`, `SRC/run/retry.ts`,
  `SRC/testing/{models,transcripts}.ts`
- `packages/einvoice/tsconfig.json`, `packages/money/package.json`, `packages/money/test/imports.test.ts`
- `tools/checks/layout.mjs`, `.dependency-cruiser.cjs`, `tools/checks/fixtures/imports/jobs-server/`

## Owns

- `packages/ai-evals/**` (new); `pnpm-lock.yaml` (run `pnpm install`, not frozen, keep the result)
- `tools/checks/layout.mjs` (add `ai-evals`); `.dependency-cruiser.cjs`: folder `packages/ai-evals`,
  allowed `[T('print', { subs: ['html'] })]` (the pure `escapeHtml` of `@erp/print/html`, reused by
  TEVLS04c), and in `serverOnly` so no app imports it; fixtures
  `tools/checks/fixtures/imports/ai-evals-server/packages/ai-evals/src/index.ts` (imports
  `@erp/server`; `expect.txt` `not-allowed:ai-evals->server`) and
  `tools/checks/fixtures/imports/ai-evals-db/packages/ai-evals/src/index.ts` (`@erp/db`; `->db`)
- `docs/DECISIONS.md` (new lines at the end); `THIRD_PARTY.md` (rows for files you port)
- `layout.mjs`, `.dependency-cruiser.cjs`, `THIRD_PARTY.md` and root `package.json` are also edited
  by TKNW, TSET and TWEM; on a merge conflict keep both sides.

## Interfaces (provide exactly these names)

- `package.json`: `@erp/ai-evals`, `type: module`, exports `.` → `src/index.ts`, `./testing` →
  `src/testing/index.ts`; dependencies `ai`, `zod` (`catalog:`), `@erp/print` (`workspace:*`, for
  `/html` only); dev `typescript`, `vitest`, `@types/node`; script `typecheck`. `tsconfig.json` like
  `packages/einvoice` (`include: ["src", "test"]`, `types: ["node"]`).
- `src/ports.ts`: `EvalMessage { role: 'user' | 'assistant'; content }`; `ModelToolSpec`,
  `ModelToolCall` (as model.ts); `ModelPortInput { system; messages: readonly EvalMessage[];
  tools: ModelTools; output?: z.ZodType; maxOutputTokens?; hints?: Readonly<Record<string, unknown>>
  (stand-ins only); signal?: AbortSignal }`; `ModelPortTurn { text; toolCalls; tokens; object?:
  unknown; usage?: { input; output }; model?: string }`; `ModelPort { label; turn(input:
  ModelPortInput): Promise<ModelPortTurn> }` — chosen so `askModel` (after TEVLS01b) is assignable to
  `turn` without a wrapper; `BotAction { kind; detail? }`; `ConversationMessage { from: 'customer' |
  'bot'; text; at }` (ISO, UTC); `BotReply { text; actions; facts?: Record<string, unknown>;
  outcome?: string | null; tokens?; model? }`; `BotPort { label; reply({ scenario, conversation,
  now, signal }) }`; `Clock { now(): Date }`, `systemClock`, `fixedClock(start, stepMs = 1000)`.
- `src/errors.ts` (from `SRC/run/retry.ts`, without `withRetries`): `EvalAbortError`, `JudgeError`,
  `EvalConfigError`, `FailureClass` (`config | judge | serving | timeout | harness`),
  `failureClass(error)` (AI SDK `APICallError`, `RetryError` → `serving`; `NoObjectGeneratedError`
  and `JudgeError` → `judge`), `failureMessage(error)` (never request content).
- `src/types.ts` (domain-free versions of the source types): `Suite { id; title; timeZone; context }`,
  `Profile { id; title; summary; settings }`, `Persona` (as SRC, `build(suite)`), `PersonaInstance`
  (`truth: Record<string, string | number | boolean | null>`, `revealed`/`volunteered` as fact keys,
  `opening`, `beats`, `silence`, `probes`, `possibleSignals`, `fullyScripted`, `expect`),
  `Expectations { handoff; outcomes?; factsToCapture; forbiddenInReplies; tags }`, `Scenario { id;
  suite; persona; instance; profile; channel; startAt; expect; core }`, `RunMode = 'live' |
  'stand-in'`. The grade types (checks, rubric, judge, grade) are TEVLS03's, in `src/grade/types.ts`.
- `src/simulate/transcript.ts` (from SRC, domain-free): entries `customer | bot | event`, `EndReason`,
  `Transcript`, `Usage`, `botEntries`, `customerEntries`, `botTexts`, `allActions`.
- `src/testing/`: `scriptedModel(turns)` (a `ModelPort` replaying turns, `object` included),
  `scriptedBot(replies)`, `demoScenario(overrides)` (one generic scenario built in `src`, usable by
  `src/calibration`), `customerSays`, `botSays`, `transcriptOf` (from `SRC/testing/{models,transcripts}.ts`).
- `src/index.ts` exports all of the above.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the test files below; run
`pnpm verify` once, last.

- `pnpm verify` exits 0 (it runs `pnpm check`: layout, imports, licences, selftest with the two new fixtures)
- `pnpm test packages/ai-evals/test/imports.test.ts packages/ai-evals/test/ports.test.ts` passes
- `test/imports.test.ts`: every `src` import is relative, `ai`, `zod`, `@erp/print/html`,
  `node:fs/promises` or `node:path`; and every `test/**/*.test.ts` starts with
  `// @vitest-environment node` (the package is in the happy-dom project of `vitest.config.ts`)
- `test/ports.test.ts`: `fixedClock`, `scriptedModel`, `scriptedBot`, `failureClass` for each class
  (AI SDK errors built with their constructors, no network)
- `test $(grep -c '^- TEVLS01:' docs/DECISIONS.md) -ge 4` and both quoted phrases grep
- `THIRD_PARTY.md` has a row per ported file (source URL and branch, the commit, licence "owner's
  own code", changes)

## Do not change

- `vitest.config.ts`, frozen contract files, `e2e/**`, `playwright*.ts`, `CLAUDE.md`,
  `packages/server/**` (TEVLS01b changes the adapter).

## Out of scope

- The `askModel` extension (TEVLS01b); matrix and simulator (TEVLS02); grading (TEVLS03, TEVLS03b);
  runs and reports (TEVLS04–TEVLS04c). No screen, route, feature key or migration. This step does
  not touch tenant isolation, sign-in or permissions. No live model call anywhere, tests included.
