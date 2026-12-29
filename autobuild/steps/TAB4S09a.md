# TAB4S09a · Acceptance

## Outcome

Everything track TAB4 promises is measured once more on the finished code, one command after the other, and written down with its numbers. What cannot be measured here is said, not guessed.

## Read

- autobuild/steps/TAB4-common.md; the reports autobuild/reports/TAB4*.md, only their lines `Findings:`, `Not verified:`, `Browser seconds:`

## What was promised

| | |
| --- | --- |
| Q43.401 | A kind says how the AI may propose for it; a tenant's kind only from that tenant's own things, a platform kind only from numbers and contents of versions |
| Q43.402 | The model gets facts, the version in use, limits, earlier results and forecast, answers with a version and a reason, is asked again once when the answer does not fit; every text is data |
| Q43.403 | A good answer becomes a test of origin `ai`; it starts only when every limit holds and it can teach something, else refused, too few, or waiting for a person's yes to its codes and amounts |
| Q43.404 | Daily for the platform, at most five; at most one a week for a tenant; 30 days after a return; never asked twice, also after a kill |
| Q43.405 | Recorded, at most a set amount a month, can be switched off; a tenant's words stay in the tenant and on its route |
| Q43.406 | The result in plain words from the catalog and the figures, the reason beside it as the AI's words |
| Q43.407 | Staff list, start or decline, set on and amount; one that waits 30 days is declined; both pages |

## Owns

- autobuild/reports/TAB4S09a.md; autobuild/kpi.json and docs/KPI_LOG.md through the commands. No code.

## How

1. `git fetch origin`. Is TAB2 or TAB3 in `main` by now with commits that this branch does not have? Say so in the report; merging `main` is the chain's step, not yours.
2. `node autobuild/steps/tab4-checks.mjs measure TAB4S09a KTB11 KTB11-kills faults K1 K2 eval`, nothing beside it (about 15 minutes, in the background). It runs, one after the other, KTB 11, its part `kills`, `experiment-proposals.mjs --fault all`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm ai:eval --task experiments.propose`, and records how each ended; the gate reads that record and measures nothing again.
3. Then one full `pnpm verify`, alone. The track session starts it when you have ended and waits for it (autobuild/steps/TAB4-common.md, "Working quickly"): write `Verify: runs, the session records its end here`. It goes to its end, also past 1,000 s. The 38 stories told to the real homes and all attacks are in it.
4. For each requirement: the test or command that shows it, and what is missing.

## Done when

- the report has `Verify: exit 0 in <n> s`, and a line for each measure that begins with its name: `KTB11: 0 of 200, <n> s`, `KTB11-kills: …`, `faults: …`, `K1: …`, `K2: …`, `eval: …`
- `node autobuild/steps/tab4-checks.mjs review-f` passes: the required review was made and names its model
- `node autobuild/steps/tab4-checks.mjs same-as-reviewed` passes: the code that review read is unchanged since, or the difference was read too. When it fails, stop with `STATUS: BLOCKED`: the track session gets that reading
- the report has a line for each requirement that begins with its number (`Q43.401 …`), `Live: not measured, needs ANTHROPIC_API_KEY and AI_MODEL: pnpm ai:eval --task experiments.propose --live`, and `Not verified:`
- a failure is a finding with file and line and `STATUS: BLOCKED`, never repaired here and never repeated until it passes
- `git status` names nothing under packages, apps, tools or e2e

## Out of scope

- Repairs, documents (TAB4S09b), a new acceptance suite: the time of the acceptance run is full (order 461), so none is added. The whole browser suite runs at closing, as autobuild/CHAIN.md says.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs readings TAB4S09a KTB11 KTB11-kills faults K1 K2 eval`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S09a`
- `node autobuild/steps/tab4-checks.mjs review-f`
- `node autobuild/steps/tab4-checks.mjs same-as-reviewed`
- `test -z "$(git status --porcelain -- packages apps tools e2e)" || { echo "code changed"; exit 1; }`
- `node autobuild/steps/tab4-checks.mjs report TAB4S09a 'Q43.401' 'Q43.402' 'Q43.403' 'Q43.404' 'Q43.405' 'Q43.406' 'Q43.407' 'Live: not measured' 'Not verified:'`
