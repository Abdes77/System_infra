# Plan review of track T13F

## Round 1

Three read-only critics reviewed `autobuild/PLANNING.md`, the spec, the design, the plan and the
briefs:
- completeness and architecture: ran on **opus at high**, not Fable (owner rule of
  9 December 2026: no agent runs on Fable in this build);
- step design: opus at high;
- model, effort and cost: opus at high.

The planning agent checked each finding against the code before writing it into a brief, applied
it, and ran `node autobuild/ab.mjs validate` until it reported 0 errors.

| # | Finding | How it was applied |
| --- | --- | --- |
| 1 | `models` lists fable, which this build does not use | `models` is `["haiku", "sonnet", "opus"]` |
| 2 | T13FS02 is two risk classes in one step | Split into T13FS02a (`ai-step.ts`: system text, frame, output rules, `askAiStep`; `askText`'s `abortSignal`; `textModelReady`; unit tests with no database) and T13FS02b (engine runner, codes and texts, `WRITING_STEP_TYPES`, usage and limit, attack cases, `kpi:k1`). Both are opus at high with an opus review at high. T13FS03 depends on T13FS02a |
| 3 | Fable second look; reviewer focus | T13FS02b's `why` names the line owed in `autobuild/FABLE_OWED.md`. Its brief has a "For the reviewer" section: real rendering in case 1, the spy on every attempt, tag variants, usage once per attempt, `runGet` showing no answer, the signal, protected paths |
| 4 | Tiers | T13FS01: sonnet at high, review opus at high. T13FS03: review opus at high. T13FS05: review null, `skip_verify`, checks `t13f-docs.mjs`, `pnpm check`, `contract.test.ts`. T13FS04 stays sonnet at medium |
| 5 | Verify takes about 20 minutes | Every brief: builders run typecheck, lint and the step's tests, and a full verify only in the background. `kpi:k1` and `kpi:ai` are left to the gate; `autobuild/kpi.json` and `docs/KPI_LOG.md` are owned where those run |
| 6 | Check timeouts | `kpi:k1` 600 s, `kpi:ai` 300 s; the duplicate `pnpm check` was dropped from T13FS01 |
| 7 | Pause-on-verify-time rule | Not added (see "Not taken") |
| 8 | `contract.test.ts` pins `FEATURES` | Verified at lines 128 to 200. Owned by T13FS01, with the list and title to extend; in its test command and plan check |
| 9 | `exports.test.ts` pins public names | Verified (14 values, 13 types, "27 names"). T13FS01 exports `AI_STEP_LIMITS` and `aiStepOutputSchema`, updates the counts, and writes a DECISIONS line. T13FS03 reuses the schema. `t13f-format.mjs` checks both |
| 10 | The corpus needs a WORKFLOWS example | Verified (`<!-- corpus: … -->` markers). T13FS01 owns `docs/WORKFLOWS.md` with `step-ai.valid.json` |
| 11 | `workflow-check.test.ts` cases | Owned by T13FS01, with the three cases required |
| 12 | Starter not stated | Exact starter, comment change and `STEP_INPUT` members are in T13FS01 |
| 13 | `cli.test.ts` | Owned by T13FS01 for one `parseEvalArgs(['--task', 'workflow.step'])` case |
| 14 | MUST: the stand-in echo would pass as a text answer | `textModelReady(route, task)` beside `stepsModelReady` (verified, line 912; `euConfigured` line 896). The runner checks it through `aiStepHooks.ready`; when false it fails `ai_unavailable_route` with no call. Test and DECISIONS line |
| 15 | MUST: truncation | `stop: 'max_tokens'` gives `ai_invalid_output` for every kind. For `text`, a per-call `maxOutputTokens` = the task's limit + ceil(maxChars / 2) (`AskTextInput.maxOutputTokens` exists; the adapter caps it at 16,000). Scripted tests and a DECISIONS line |
| 16 | Input cap; 4xx | `AI_STEP_LIMITS.inputChars` (20,000) fails `too_large` (an existing code). A 4xx `APICallError` other than 408, 409 and 429 (rethrown unchanged by `providerFailure`, verified) fails the new code `ai_request_refused`. Tests and DECISIONS lines |
| 17 | Daily limit code | New code `ai_daily_limit`. A refusal by `countDaily` writes no `ai_requests`. Each retry counts against the limit and writes its own `ai_requests` (N attempts give N, tested). `quota` is not added before part 6 |
| 18 | Case 1 | `definition_stale` with zero model calls for a directly hidden field, for both principals (limited member with `runAs: trigger`, service role with `runAs: role`); the brief asks whether publish refuses each body (`commitVersion` otherwise). A withheld-value variant if main allows it, else a DECISIONS line |
| 19 | Test titles and a check | Titles `T13F 1: …` (at least 2) and `T13F 2: …`. New check `autobuild/checks/t13f-runner.mjs` runs `ai-step.test.ts` with the JSON reporter; none failed or skipped |
| 20 | Raw text | `askAiStep` returns `text` in both arms |
| 21 | Last attempt | `AbortSignal.any([ctx.job.signal, AbortSignal.timeout(LAST_ATTEMPT_RUNNER_MS)])` on the last attempt; a local equal constant if the import makes a cycle |
| 22 | Quota site | DECISIONS line and report Findings line: `steps/ai.ts` is the `checkQuota('ai.tokens_month')` / `QUOTA_SITES` site |
| 23 | Stand-in honesty in T13FS03 | `runStepCase` fails a case whose raw text is not the script's (or that is not declined for a refusal). The `ai_invalid_output` exception applies to kind `injection` only. Instruction tags are refused in case instructions. The schema uses `aiStepOutputSchema` |
| 24 | T13FS05 references | HOWTO lines 1273 to 1296 ("Add an AI task", "Run the AI evaluation"; verified). Lines for `cases/workflow-step/` and `--task workflow.step`. It reads only reports that exist, T13FS04's if present. The ARCHITECTURE line names the `QUOTA_SITES` site. `t13f-docs.mjs` checks these words |

Also changed: T13FS03 moved to milestone M2, so M1 (T13FS01, T13FS02a, T13FS02b) needs no
`integrate` step. T13FS04's acceptance run puts the whole track together. Requirements Q13.83 and
Q13.84 now name the codes as built.

### Not taken

- **A rule to pause when verify exceeds 1,000 s.** The owner's rule of 18 December 2026 ("Keep
  going") replaces it: a gate that timed out is run once more and noted in the report and in
  DECISIONS, and the build continues. No limit is raised.
- **Raising T13FS04 above sonnet at medium.** It only runs fixed commands. Every reading is also a
  gate check, and every product path is protected.

### Warnings of `validate` left as they are

- **No `harden` step.** T13FS02b's independent review at opus high covers the security pass, and
  a Fable second look is owed through `autobuild/FABLE_OWED.md`.
- **The last step is `docs`, not `accept`.** `autobuild/CHAIN.md` ("A track session", item 3) and
  the spec put the documents after the acceptance run.
