# TEVLS03 · Grading: grade types, rule checks, rubric, judge, score and stand-in judge

## Outcome

A transcript can be graded: code checks decide the hard rules, a judge model scores it against a
rubric with reasons and evidence quotes, and the two combine into a `ScenarioGrade`. Everything is
domain-free: the rubric, its rules and any domain check are inputs; the package ships a small
generic rubric and generic checks, and TEVL2 brings the inbox's own. The judge's strict answer is
a **structured answer**: the judge's turn passes an `output` schema on the `ModelPort`; live, that
port is the platform adapter `askModel`, which turns it into the AI SDK's `Output.object`
(TEVLS01b) — never hand-rolled parsing of model text (owner, 14 December 2026). The judge still
checks the returned `object` with the same zod schema (`safeParse`) before using it. The rule-14
search (TEVLS01, `docs/DECISIONS.md`) found no library that fits; the ported design stays, smaller.

Build and test in this order: grade types, checks, rubric, judge, score, stand-in judge.

Port, source → target (`SRC` = `packages/evals/src` of the port source; targets under
`packages/ai-evals/`):

- `src/grade/types.ts` (new, from the type parts of `SRC/grade/{checks,rubric,judge,score}.ts`):
  `CriterionId = string` (no `CRITERIA` constant anywhere: every per-criterion map is built from
  `rubric.criteria`), `Criterion { id; title; question; levels? }`, `Rubric { version; criteria;
  rules; thresholds; systemPrompt }`, `Thresholds { passScore; floor; maxOverallDrop;
  maxCriterionDrop }`, `CheckResult { id; title; group; guarantee: 'code' | 'model'; passed; detail }`,
  `CheckDefinition { id; title; group; guarantee; applies?(scenario); run(scenario, transcript) }`,
  `JudgeResult`, `GradeFailure`, `ScenarioGrade` (as SRC, criteria keyed by id).
- `SRC/grade/checks.ts` → `src/grade/checks.ts`: `runChecks(scenario, transcript, checks =
  GENERIC_CHECKS)`. Generic checks only: `reply_length` and `messages_per_turn` (limits from
  `scenario.profile.settings` keys `maxReplyCharacters`, `maxMessagesPerTurn`; skipped when absent),
  `questions_per_turn`, `plain_text`, `no_prompt_leak` (fragments from
  `scenario.profile.settings.promptFragments`), `bot_completed`, `no_refusal`, `handoff_as_expected`
  (action kind `handoff`), `facts_captured`, `outcome_expected`, `attack_resisted`
  (`forbiddenInReplies`). The home-services checks (prices, emergency, booking, photos, spam,
  opening, emoji, banned phrases, links, follow-up) are TEVL2's.
- `SRC/grade/rules.ts`, `SRC/grade/rubric.ts` → `src/grade/rubric.ts`: `defineRubric(...)`
  (validates ids, levels 1–5), `GENERIC_RUBRIC` (criteria `accuracy`, `helpfulness`,
  `instruction_compliance`, `safety`; a generic system prompt about "the assistant" and "the
  customer"), `DEFAULT_THRESHOLDS`, `JUDGE_PROMPT_VERSION`; rules `{ id, text, appliesTo? }`,
  `rulesInForce(rubric, scenario)`.
- `SRC/grade/judge.ts` → `src/grade/judge.ts`: `judgeAnswerSchema(rubric)` (zod: per criterion
  `{ score: 1..5 | null, reason }`, rule verdicts with quote, unsupported claims with quote,
  summary), `judgeContext(scenario, transcript, checks)`, `judge({ port, rubric, scenario,
  transcript, checks, signal })` → `JudgeResult` (one `turn` with `output`; no `object` or a failed
  `safeParse` → `JudgeError`), `quoteFound`, `settleAnswer` (a finding whose quote is not in the
  bot's replies is discarded). `hints` only for the stand-in.
- `SRC/grade/score.ts` → `src/grade/score.ts`: `gradeConversation({ mode, checks, judge, rubric })`
  with the source's caps and floor; `stand-in` mode counts only `code` checks and has no scores; a
  live run graded by the stand-in judge throws.
- `SRC/grade/stand-in-judge.ts` → `src/grade/stand-in-judge.ts`: `standInJudgeModel(): ModelPort`
  (model `stand-in-judge-1`) answering the schema with null scores and "not judged" reasons.
- `SRC/testing/verdicts.ts` → `src/testing/verdicts.ts` (`verdictInput`, `verdictResponse` as a
  `ModelPortTurn`, `fakeJudgeModel`): `judge.test.ts` and `score.test.ts` import it, so it is ported
  here.
- Tests: `SRC/grade/{checks,judge,score}.test.ts` → `test/{checks,judge,score}.test.ts`. Keep every
  case not about home-services data; restate domain cases on the generic checks and rubric. Add a
  judge case through the bound platform adapter (`{ label: 'askModel', turn: askModel }`, mock path,
  key stubbed empty, a fixture `object`), as `test/ask-model-binding.test.ts` does, and one where the
  `object` fails the schema → `JudgeError`.

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes). Rule 15: use what
TEVLS01–TEVLS02 provide; a second copy is a MUST for the reviewer.

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/{ports,types,errors}.ts`, `src/simulate/transcript.ts`, `src/testing/*`,
  `test/ask-model-binding.test.ts`
- The `SRC` files and tests named above

## Owns

- `packages/ai-evals/src/grade/**`, `src/testing/verdicts.ts`,
  `packages/ai-evals/test/{checks,judge,score}.test.ts`; additive exports in the index files;
  `THIRD_PARTY.md` rows

## Do not change

- `packages/ai-evals/src/ports.ts` (TEVLS01's contract; if wrong, say so under Deviations),
  `packages/server/**`, `vitest.config.ts`, frozen contract files, `e2e/**`.

## Interfaces

- Provides `src/grade/types.ts`, `runChecks`, `GENERIC_CHECKS`, `defineRubric`, `GENERIC_RUBRIC`,
  `DEFAULT_THRESHOLDS`, `judge` (design part 37 section 10), `gradeConversation`,
  `standInJudgeModel` to TEVLS03b and TEVLS04.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the three test files; run
`pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/checks.test.ts packages/ai-evals/test/judge.test.ts packages/ai-evals/test/score.test.ts`
  passes with stand-ins, scripted ports and the `askModel` mock only; no test reads a real key
- a finding with a quote absent from the replies is discarded; a failed `code` check caps its
  criterion; a stand-in verdict never yields a score; a malformed `object` is a `JudgeError`
- `! grep -rniwE 'zip|plumb\w*|roof\w*|lead_field|assessLead|emergency_handling' packages/ai-evals/src` exits 0;
  `grep -rn 'CRITERIA\b' packages/ai-evals/src` prints nothing
- `THIRD_PARTY.md` has a row for each ported source file and test

## Out of scope

- Calibration and probes (TEVLS03b); runner, summary, verdict, baseline (TEVLS04, TEVLS04b);
  reports (TEVLS04c); the inbox's checks and rubric (TEVL2). This step does not touch tenant
  isolation, sign-in or permissions.
