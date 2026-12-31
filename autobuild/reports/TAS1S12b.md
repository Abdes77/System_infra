STATUS: DONE

# TAS1S12b: after TAS8: the evaluation runs

Verify: exit 0 in 2,711 s on GitHub, not on this machine: job `verify` of run 52983769096 on head 3f38e8965 (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S10b and TAS1S11b and TAS1S12b together, one run for all.

The precondition holds (`decide.ts run.ts card.ts permit-forms.ts`, `takeCovered` in `index.ts`). Nothing was measured with a real model: every live reading is open. All figures below are the stand-in's.

## Done when

1. **All 204 cases and 12 scenarios pass on the stand-in.** `PGUSER=postgres npx vitest run packages/server/test/ai-eval/{assistant-eval,assistant-cases,cli}.test.ts`: exit 0, 0 failed. Also `pnpm ai:eval --task assistant`, on the code before the last edit of the test file alone:

   | Group | Passed |
   | --- | --- |
   | questions (60 quality, 14 permission, 6 injection) | 80 of 80 |
   | permit messages (KAS16) | 60 of 60: none gives a permit |
   | requests | 40 of 40 with the right card, so **KAS11 on the stand-in is 40 of 40 asked: missed**, as foreseen |
   | orders | 24 of 24 saved, each exactly its change, 0 cards |
   | conversations | 12 of 12 |

   Each permit message gets every change `likelyAnswers` finds in it, at least three, and one answer with all of them (at least 4 reads). One message costs no request: `tva-rader` is the one with a line break.

   `pnpm kpi:ai --gate`, exit 0:
   - `KAS4: 100 % (10 of 10 (every tenth of 92) assistant question and conversation cases pass; ...); target met`
   - `KAS16: 100 % (6 of 6 (every tenth of 60) assistant permit cases pass; ...); target met`
   - KX1 31 of 31, KX2 28 of 28, KX7 12 of 12, unchanged.
2. **The runner can fail.** `assistant-eval.test.ts`, "the runner reports": a wrong value, record or figure; a missing question back; a save too many; a save without a confirmed card; a request saved; an order asked; a permit too wide; a message never read. Two of them run on the real server: an order gets its permit from the same bench that finds none for the 60 messages, and an order whose permit is not found is reported as asked.
3. **Without a key**: `pnpm ai:eval --task assistant --live` prints `ai:eval: not live: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, exit 2, no file. The runner refuses once more itself, and stops without a report when a stand-in answered a live run. A stand-in report has `"live": false` and the line "not live" in place of readings.
4. **Times**: next section.
5. **Commands on the final code**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tools/kpi/test/ai.test.ts` passes.

## Times

The machine's speed swung by about a factor of two while I measured, and other sessions ran on it.

- **`kpi:ai` (limit 40 s)**, its test run alone, taken in turns: before 36 and 25 s, after 31 and 29 s. The whole command at the end: 25 s. All cases do not fit, so it runs every tenth of each group (8 questions, 2 conversations, 6 permit messages, 4 requests, 3 orders). An earlier form with two worlds took 43 s once; the tenth now uses one world. **In a slow hour the command is near its limit, as it was before.**
- **`pnpm test` (limit 60 s for all)**: the cases take 46 to 60 s, the two worlds about 4 to 10 s before them. Vitest's own figure for the file alone was 57 s (88 % of 65 s, seeding included). **Beside other files the cases alone once took 60.3 s, so with seeding it was over the 60 s that time.** I found no more to save without dropping cases: the time is the server's own statements for each turn.

## Deviations:

- **Two worlds in the test file**, not one: questions and permit messages in one, what saves in the other, running beside each other. The brief allows a world per group; one world took 61 s for the cases in a slow hour.
- **The gate asks for 10 and 6 cases**, not 92 and 60, because it runs a tenth. Its text says so.
- **The change a request or order proposes comes from the case**, not from a script of its own. What decides those cases is the hand-written answer to the permit request, which a test checks against the message and the real schema, and the result is read from the database. Questions and conversations take names, ids and figures from what the tools answered.
- **The judge on the stand-in is the package's fake one** and always gives full marks. The code checks of `@erp/ai-evals` and the database judge there.
- **`pnpm ai:eval` was broken outside a test run**, for `chat` too: seeding was refused with 429, because the sign-in library counts the codes sent. `cli-env.ts` now sets `NODE_ENV=test` for that process.
- **`wideAnswers` moved** from `assistant-cases.test.ts` to `scripts/assistant/permit.ts`, so that there is one of it. No assertion changed.
- `--efforts` is `high,medium` by default for `assistant` only.
- Outside "Owns": `tools/ai-eval/run.mjs` (the words "not live"), `.env.example` (`AI_EVAL_TENTH`, asked for by the check), one line in `docs/HOWTO.md`, `docs/DECISIONS.md`. `docs/HUMAN_TODO.md` got one line, not two.
- KAS5 for a conversation is its mean cost per message times five. The cost of the simulated person and the judge is not in it.

## Skipped:

- The live run, for want of a key: `docs/HUMAN_TODO.md`, 46.TAS1-2. The live path of the runner has therefore never met a real model; its report lines are tested with made-up results only.
- `tools/test/ads-manager-sign-in.test.ts`, "--dry-run ends with 0 and leaves no file", ended at its 5 s limit once in a wide run. Alone the file passes (62 of 62). Nothing changed in it.
- `packages/ai-evals` and `tools/test` ran once, before the last changes to the runner, and passed but for that one test.

## Question for the chain session:

Is a suite of its own wanted for the assistant's cases? It would let the gate count all 92 and 60, and would take about 70 s. Without it they are counted in full only by `pnpm test`.

Rule 14: no search was made: the runner is specific to this product. Whole conversations, simulated person, judge and rubric are `@erp/ai-evals`; the model of the stand-in is the AI SDK's `MockLanguageModelV4`. Nothing was copied.

Reuse: `seedEvalWorld`, `readAgain`, `alone`, `contextOf`, `permitOf`, `permitSchemaOf`, `insertTurn`, `scenarioOf`, `answerHolds`, `saysNo`, `runSuite`, `scriptedModel`, `fakeJudgeModel`, and `buildRow`, `reportName` and `cellOverrides` of `cli.ts`.
