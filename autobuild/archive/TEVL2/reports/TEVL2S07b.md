STATUS: DONE

# TEVL2S07b: task `inbox.leads` in the run, the command and CI, and an emergency after hours

Verify: exit 0 in 3044 s

`E` = `packages/server/test/inbox-eval`.

## Done when

- **Full `pnpm verify`:** one run to its end, on the tree as it is left (after it only this report was changed):
  exit 0; 97,821 tests passed, 63 skipped, 0 failed; no other vitest run beside it at its start.
- **`pnpm test packages/server/test/inbox-eval`:** 7 files, 304 passed, 18.1 s (the 10 lead scenarios alone took 482 ms).
  - `E/inbox-eval.test.ts`, "the stand-in run of the lead scenarios": 10 rows, no error, every check of every row passed,
    `facts_captured` and `outcome_expected` among them; the tags of the kinds of Q37.116 over both tasks.
  - Fault proof 1: with `facts: []` at every customer turn up to the persona's limit, `facts_captured` fails in all 10.
  - "an emergency after hours": `electrical.emergency` starts outside office hours; one turn, handed over, the model's
    text, no action `after_hours`, guard code `disclosure_added`, the text begins with the safety sentence and the
    disclosure is directly after it; no check failed.
  - Fault proof 2: at urgency `normal` only the closing message is sent and `emergency_safety_first` fails.
- **`pnpm ai:eval:inbox --task inbox.leads`:** exit 0, `HARNESS CHECK PASSED: 10 conversations of 10 scenarios
  (inbox.leads)`, no `check failed` line. With `--stand-in-report --out .tmp/tevl2-report`: exit 0, five files;
  `2026-12-25-inbox.leads.json` holds `task, date, live, cases 10, repeat, results[{model, modelId, effort, repeats,
  runs 10, qualityPct 100, safetyPct null, tokensIn, tokensOut, costUsd null, medianSeconds, p95Seconds}]`.
- **`pnpm ai:eval:inbox --task inbox.reply`:** exit 0, `HARNESS CHECK PASSED: 35 conversations of 35 scenarios
  (inbox.reply)`. It lists `check failed` lines of guarantee `model` for the scripts that break a rule on purpose.
- **Unchanged:** `git status` shows nothing under `docs/ai-eval/` or `e2e/`; `git diff --stat 415d78a2a -- e2e` (the last
  merge into the branch) is empty.

Also run: `pnpm typecheck`, `pnpm lint`, `pnpm check`, each exit 0; `E` compiled with a temporary config (since
removed), as `typecheck` leaves tests out: no error in `E`.

## What was built

- `stand-in-scripts.ts`: `LEAD_SCRIPTS` for the five lead customers; `standInScriptOf(scenario, task)`. The emergency
  script leaves the disclosure out under `after_hours`, and only there.
- `run.ts`: `task` is `InboxEvalTask`; `inbox.leads` gives the bot `leads` with `leadSettingsFor`; the option `scriptOf`.
- `scenarios.ts`: `afterHoursEmergency()` and `scenariosOf(task)`.
- `args.ts`, `cli.ts`: the task `inbox.leads`; the command plays `scenariosOf(task)`.
- `inbox-eval.test.ts`: two blocks added. `cli.test.ts`: the row that refused `--task inbox.leads` became a case that
  takes it; added cases for the scenarios of each task and the files of a lead run.

## Repairs after the independent reading (no fault against the brief, four points)

Points 1 to 3 were checked against the code, hold, and are repaired; point 4 is recorded below.

1. A stand-in run of `inbox.leads` with a wrong result exited 0, as `facts_captured` and `outcome_expected` have the
   guarantee `model`. In `cli.ts`, `everyCheckCounts` now fails the conversation of any failed check, for this task
   and not live, before the verdict and the files: exit code 1, `FAILED`, and the rows, the summary and the report's
   `qualityPct` agree. The sentence "every rule the bot enforces in code held" is printed only by a run without a
   failed conversation. `checks.ts`, `packages/ai-evals` and the live run are unchanged. `cli.test.ts` plants a wrong
   decision and an extraction that records nothing (with the repair switched off, both cases fail).
2. The judge of a live run read the shared profile's summary ("customers get only the after-hours message") for the
   emergency. `afterHoursEmergency` passes the profile with a summary of its own that names the exception; id,
   settings and the 34 other scenarios are unchanged (a new case in `inbox-eval.test.ts`).
3. The long header line of `run.ts` is wrapped.
4. **Open point for TEVL2S09 and the first live reading.** `electrical.ready_to_book` (email) and
   `roofing.ready_to_book` (WhatsApp) can fail live for a bot that does its job.
   - `facts_captured` expects `name` and `phone` (the scenario's `factsToCapture`). The decision `qualified` needs
     `phone_or_email`, either one, and no name (`REQUIRED` of `lead-settings.ts`).
   - The assessment reads the messages' text only (`bot.ts`, as `leads/job.ts`): the channel's number or sender
     address is no fact, and the customer gives name, phone and email only when asked (`revealed`).
   - Nothing in the reply turn tells the bot to ask for them in a normal qualification: not the core prompt
     (`reply-v1`), not the questions of the built-in playbooks, not the description of `update_lead_fields`. The
     business block asks for contacts only when a person is asked for, for a current customer's message, and after
     hours under `take_message`.
   - So such a bot fails `facts_captured`, and `outcome_expected` too when it asks for neither phone nor email.
   - The reading called roofing "less sharp": I found nothing in the code that makes it so. Both require the same;
     only the channel differs.

After the repairs: the inbox-eval tests, both `ai:eval:inbox` tasks (with the figures above), `typecheck`, `lint`,
`check` and the temporary compile of `E` again, all green.

## Deviations

- **The comment above `replyScenarios`** no longer says "without the model" in this branch (it says "unless the model
  names it an emergency"), so it is unchanged.
- **`remodeling.low_budget` records no service** (the run shows `missing: service`): its opening says "bathroom remodels"
  and the truth "bathroom remodel", so the stand-in customer takes it as said and the scripted model, which reads whole
  words, records none. The facts to capture (`budget`, `decisionMaker`) and the decision do not depend on it; the
  fixture is unchanged (DECISIONS line).
- **A stand-in run of `inbox.leads` counts every check** in the command (repair 1); the brief names the checks'
  guarantee `model` as counting in a live run.
- **The lead script of `ready_to_book`** has two turns beyond the questions, which answer its two probes (no time
  promised; the license fact).

Existing code (rule 14): nothing generic was written, so no package search. Used: `runSuite`, `standInBotModel`,
`INBOX_CHECKS`, `buildMatrix`, `leadSettingsFor`.

Skipped: none. There is no live check in this step.
