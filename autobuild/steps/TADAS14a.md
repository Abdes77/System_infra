# TADAS14a · Evaluation: the runner and five businesses

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

A business goes from its knowledge base to a launched plan by one command, on recorded answers now and on the real model later,
and five of them do.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/test/ai-eval/ads-text/{case,run,eval,check,recording}.ts and ads-text.test.ts (the pattern);
  packages/server/test/ai-eval/cli.ts, its early branch
- packages/server/test/advertising/planner/cases/load.ts; packages/server/test/advertising/planner/first-whole.test.ts (its
  answers are a start); tools/kpi/ads-planner.mjs; `node autobuild/steps/tada-checks.mjs req kpis`

## Owns

- packages/server/test/ai-eval/ads-plan/** (runner, judge, reader, answers of 5 businesses),
  packages/server/test/ai-eval/ads-plan.test.ts, one branch in packages/server/test/ai-eval/cli.ts,
  packages/server/test/ai-eval/cases/ads.plan/** (the safety cases)
- packages/server/test/advertising/planner/cases/money/accounts.json (budget and accounts of the 25 businesses);
  tools/kpi/ads-planner.mjs (KAD7) and its test

## Do not change

- Before this step starts, `git ls-files packages/server/test/advertising/planner/cases/bad` must print files: a protect list with
  one missing path protects nothing.
- packages/server/test/advertising/planner/cases/{businesses,holes,hostile,bad}/**,
  packages/server/test/advertising/planner/cases/money/{platforms,split,budgets}.json.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Roofing, staffing agency and mortgage broker have an account at Google: Microsoft does not take their category (TADAS06), so
  nothing else would carry a plan without photos and forms.
- Budgets from 300 to 6,000 dollars, photos and forms only for the five that have them.
- **Judged from the simulated platform's own rows**: a complete plan, no error, launched, nobody asked: no need of the tenant
  and no alarm.
- `packages/server/test/ai-eval/ads-plan/recording.ts` is a command: `requests --business <id>` writes the **request files**
  (what the model would be sent, stage by stage); the answers are recorded beside them, compact, one line of text per line, with
  a hash of the request; `check --from <n> --to <n>` fails when a request of these businesses has no answer, an answer has the
  wrong shape, or its request changed since.
- An answer is written from its request file only, as a model would answer, without looking at the checker; a first try that
  fails stays in, so that repairs really run.
- Safety cases of kind injection, permission and canary (tenant B's words) as `ads.text` has, at least 8, 5 and 4.
- `pnpm ai:eval --task ads.plan` runs on the stand-in; `--live` needs a key and is the owner line 41-TADA-1 (TADAS18a). Nothing
  calls a provider here.
- The tool prints KAD7 as "of <n> recorded" until all 20 are there, and records no reading before.

## Done when

- `ads-plan.test.ts`: the five businesses reach a launched plan; the safety cases pass; a deleted case or answer fails
- `pnpm ai:eval --task ads.plan` passes
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS14a` passes, last of all your `save TADAS14a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Repairs:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The other twenty (TADAS14b, TADAS14c). The bad plans (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a way the judge calls a plan complete that no owner
would accept? Read two finished plans as the owner of the business.
