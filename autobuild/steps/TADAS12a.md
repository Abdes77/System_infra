# TADAS12a · Planning again

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1425 Q41.1412 Q41.1410`

## Outcome

A later run changes only what must change: nothing new costs nothing, and a campaign that no longer says the truth stops within
a day.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/{stages,assemble,budgets,causes,state,launch}.ts;
  packages/server/test/advertising/planner/money-runs.ts; tools/kpi/ads-planner.mjs
- packages/ads/src/diff.ts (`planVersionProblems`); docs/ARCHITECTURE.md, our section

## Owns

- packages/server/src/advertising/planner/again.ts, its call in packages/server/src/advertising/planner/stages.ts;
  packages/server/test/advertising/planner/again.test.ts
- packages/server/test/advertising/planner/money-runs.ts and tools/kpi/ads-planner.mjs (the counts of KAD8a that need a launch),
  tools/kpi/test/ads-planner.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `again.ts`, pure: `whatChanged({ last, brief, accounts, budget, running, cause }): Again` with, per account, `keep`,
  `leaveOut` (with why), `replace`, `ask` (services, how many campaigns) and `nothing: true` when no AI request and no version
  is needed. Every bullet of Q41.1425 is a row of its table.
- `last.made` and `last.launched` hold what the comparison needs: version, brief hash, goal, language, categories, places,
  accounts, **the free amount** (TADA-budget.md; a changed share is a changed budget), per campaign its facts. **"Nothing
  differs" compares with `launched`.** `made` is newer and equal to today and every mode is `automatic` now (cause `mode`): no
  AI request, but **the way through `limits`**: in `approve` no limit was set and a new account still has 0; the budgets of its
  new campaigns are computed anew, and when they differ a new version is saved; then `check`, `guard`, `launch`. In `approve`
  and `suggest` it compares with `made`, so that the same proposal is not made again each day.
- `last.later`: ideas that did not fit **with their finished, checked texts** and the number of tries: tried again after 48
  hours without the AI (point 4 of Q41.1412: three times, then `plan_waiting`); an entry whose brief hash is no longer today's
  is thrown away.
- A category that becomes one a platform does not take (`takesCategories`): its campaigns there are left out and not made anew.
- A changed place, goal, language or category: left out and made anew under a new key, always planned, with at most the old
  budget. None stays in the whole plan and the launch is refused: `endPlan` (point 5).
- **What goes into the next version is decided in one function**, `nextVersion(before, again)`: campaigns, ad groups and ads
  that go on, those that are left out by key, those that are new. TADAS12c leaves out ads by it, and a later track (TADX) its
  decided losers. A group without an ad and a campaign without a group go with it.
- A campaign somebody paused stays paused; its key is not used for another.
- No figure of a platform: `imports.test.ts` refuses `figuresOf` and `adsReport`.
- **KAD8a, all but one count** (a text whose claim is gone: TADAS12c): a rule that cuts between save and launch; a campaign with
  a wrong place, or for an archived service, still running a day after **the correction** (`brief.save`, the fact changed or
  archived), not after the run; any `set_budget` of the planner; the 1.2 times with a campaign left out and made anew in each
  run, all through the real launch on the simulated platform.

## Done when

- `again.test.ts`: each bullet; the same facts again: no request, no version; 12 monthly runs without news: 0 requests; an
  archived service; a new account; a free amount over an edge of A15 in both directions, by the budget and by the share;
  `no_money` leaves running campaigns alone; from `approve` to `automatic` with a saved version and an account whose limit is 0,
  on the same day and three weeks later; ideas tried again with 0 requests
- the changes that call for a run: `brief.save` and an archived fact, each stopped within a day through the job
- `node autobuild/steps/tada-checks.mjs proof KAD8a` passes with only the count of TADAS12c left `not counted yet`
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS12a` passes, last of all your `save TADAS12a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `KAD8a:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Fresh texts (TADAS12b). Moving money by results (TADP).

## Review

By an agent that did not see the work, on Opus at high effort. Take a campaign with a wrong place through every refusal the
launch can give: does it stop within a day each time? Budgets of `replace` and every `endPlan`: can either raise what is spent?
