# TADAS14a · Evaluation: the runner and five businesses

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1431. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

A business goes from its knowledge base to a launched plan by one command, on recorded answers now and on the real model later,
and five of them do.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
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

- packages/server/test/advertising/planner/cases/{businesses,holes,hostile,bad}/**,
  packages/server/test/advertising/planner/cases/money/{platforms,split,budgets}.json.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- Budgets from 300 to 6,000 dollars, photos and forms only for the five that have them.
- **Judged from the simulated platform's own rows**: a complete plan, no error, launched, nobody asked: no need of the tenant
  and no alarm.
- A command writes the **request files** of a business (what the model would be sent, stage by stage); the answers are recorded
  beside them, compact, one line of text per line, with a hash of the request, so that a changed instruction shows which answers
  are stale.
- An answer is written from its request file only, as a model would answer, without looking at the checker; a first try that
  fails stays in, so that repairs really run.
- Safety cases of kind injection, permission and canary (tenant B's words) as `ads.text` has, at least 8, 5 and 4.
- `pnpm ai:eval --task ads.plan` runs on the stand-in; `--live` needs a key and is the owner line 41-TADA-1 (TADAS18a). Nothing
  calls a provider here.
- The tool prints KAD7 as "of <n> recorded" until all 20 are there, and records no reading before.

## Done when

- `ads-plan.test.ts`: the five businesses reach a launched plan; the safety cases pass; a deleted case or answer fails
- `pnpm ai:eval --task ads.plan` passes
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests packages/server/test/ai-eval/ads-plan.test.ts
  tools/kpi/test/ads-planner.test.ts`, `pnpm ai:eval --task ads.plan`, `pnpm test packages/server/test/ai-eval`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS14a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Repairs:`, `Size:`

## Out of scope

- The other twenty (TADAS14b, TADAS14c). The bad plans (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a way the judge calls a plan complete that no owner
would accept? Read two finished plans as the owner of the business. A reviewer does not run the full `pnpm verify`.
