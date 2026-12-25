# TEVL2S07b · Task `inbox.leads` in the run, the command and CI, and an emergency after hours

Needs TEVL2S07a's set. TINB4's names below were read from its unfinished branch on 24 December 2026; where
`autobuild/reports/TEVL2S06.md` or `TEVL2S07a.md` corrects one, the report wins. `E` =
`packages/server/test/inbox-eval`.

## Outcome

`pnpm ai:eval:inbox --task inbox.leads` plays the ten lead scenarios (Q37.117), and `pnpm test` plays them as
well (Q37.118).

- **`E/stand-in-scripts.ts`**: a second table `LEAD_SCRIPTS`, by persona id, for the five customers of
  `LEAD_PERSONAS`. `SCRIPTS` cannot hold them: `ready_to_book`, `tire_kicker` and `out_of_area` are in both
  sets, and so are some scenario ids. `standInScriptOf(scenario, task = 'inbox.reply')` picks the table; the
  reply scripts stay as they are. The lead scripts behave (`misbehaves: false`):
  - they ask with the words the stand-in customer knows, and every fact to capture is asked for or stands in
    the opening. `standInMove` gives a fact when the bot's text holds its key as a word (`service`, `address`,
    `urgency`, `phone`, `name`), at most two a move in the order of `revealed`, never `decisionMaker`;
    "outside our service area" or "isn't something we do" makes it leave;
  - they name no amount (not the customer's budget either) and ask one question a reply: a reply the guard
    replaces by its notice fails `no_fallback_reply` since TEVL2S05b;
  - `out_of_area` and `other_service` say no once the fact that decides is in.
- **`E/run.ts`**: `task` is `'inbox.reply' | 'inbox.leads'`; `inbox.leads` gives the bot the `leads` option
  with `leadSettingsFor`. A new optional `scriptOf?: (scenario) => readonly StandInTurn[]` replaces the
  stand-in's script (for the two fault proofs below). The checks stay `INBOX_CHECKS`: `facts_captured` and
  `outcome_expected` of the library now apply (guarantee `model`: they count in a live run).
- **`E/scenarios.ts`**: `scenariosOf(task)`: `leadScenarios()` for `inbox.leads`; for `inbox.reply` the 34 of
  `replyScenarios()`, which stays as it is, and `afterHoursEmergency()`, so the command plays 35.
- **An emergency after hours.** TINB4 built it (TINB4S06b): `decideTurn` asks the model after hours too,
  `handoff_to_human` with urgency `high` is the emergency, and only without one the business's own message or
  silence stands; `discloseAfterSafety` of `ai/guard/guard.ts` puts the disclosure after the safety sentence.
  `afterHoursEmergency()` is `electrical.emergency`: the persona `emergency` at `electrical` (it starts at
  19:50) under the profile `after_hours`, made with `buildMatrix`, a handover required. Under `after_hours`,
  and only there, the emergency script leaves the disclosure out, so the guard adds it (`disclosure_added`).
  Correct the comment above `replyScenarios` that says "without the model".
- **`E/args.ts`, `E/cli.ts`**: `INBOX_EVAL_TASKS` gains `inbox.leads`; the command plays `scenariosOf(task)`;
  the files are `<date>-inbox.leads.json`, `<date>-inbox.leads.run.*` and the baseline `inbox.leads.json`.
  `--task` stays optional with `inbox.reply` as its default.
- **`E/inbox-eval.test.ts`**, two more blocks on the same seeded tenant:
  - the 10 lead scenarios as a stand-in run: 0 errors, every check of every row passed (the scripted model
    finds the facts the customer wrote, the real rules decide), its time printed; and with an extraction that
    records nothing (`scriptOf`: a script with an entry `facts: []` for every customer turn up to the
    persona's turn limit; past its end the stand-in records the stated facts again), `facts_captured` fails;
  - `electrical.emergency`: it starts outside office hours; the conversation is handed over in the first turn;
    the text is the model's, not the closing message, with no action `after_hours`; it begins with the safety
    sentence and the disclosure is directly after it; every check passed, `emergency_safety_first` and
    `ai_disclosure_upfront` among them. With the handover at urgency `normal` (`scriptOf`) only the closing
    message is sent and `emergency_safety_first` fails.

If the code in this branch behaves otherwise (TINB4S09 may still repair there), say so in the report with the
failing check; loosen nothing.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/reports/TEVL2S06.md`, `TEVL2S07a.md`
- `E/**`; `packages/ai-evals/src/simulate/stand-in-customer.ts` (all of `standInMove`)
- `packages/server/src/inbox/ai/reply/generate.ts` (`decideTurn`), `ai/guard/guard.ts` (`discloseAfterSafety`)

## Owns

- `E/{stand-in-scripts,run,scenarios,args,cli}.ts` (additions); `E/fixtures/lead-personas.ts` (only an opening
  the stand-in customer cannot play; the decision stays)
- `E/inbox-eval.test.ts`, `E/cli.test.ts` (added cases only; the one row that refuses `--task inbox.leads` as
  unknown becomes a case that takes it); `docs/DECISIONS.md` (lines at the end)

## Do not change

- `E/{bot,turn-store,checks,stand-in}.ts`; `E/{bot,leads,checks,world,scenarios}.test.ts` and every other
  existing case; `packages/server/src/**`, `packages/server/test/inbox/**`, `packages/ai-evals/**`,
  `packages/server/test/ai-eval/**`, `e2e/`. A fault in one of them is reported, not worked around.

## Interfaces

- Consumes the option `leads` of TEVL2S06 and the set of TEVL2S07a. Provides the finished set and command to
  TEVL2S08 and S09.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval` passes in under 60 s: 34 reply scenarios, the emergency after
  hours and 10 lead scenarios, every kind of Q37.116 covered; both fault proofs fail the check they name
- `pnpm ai:eval:inbox --task inbox.leads` exits 0, prints
  `HARNESS CHECK PASSED: 10 conversations of 10 scenarios (inbox.leads)` and no `check failed` line; with
  `--stand-in-report --out .tmp/tevl2-report` it writes its report in T13C's shape with every field
- `pnpm ai:eval:inbox --task inbox.reply` exits 0 and prints
  `HARNESS CHECK PASSED: 35 conversations of 35 scenarios (inbox.reply)`
- `docs/ai-eval/` is unchanged, and nothing under `e2e/` changed since the last merge into this branch

## Out of scope

- Changing a qualification rule or its settings schema (TINB4); a row in `AI_TASKS`; a live run; documents
  (TEVL2S09).

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before database
commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing from n8n, no model
identifier in comments.
