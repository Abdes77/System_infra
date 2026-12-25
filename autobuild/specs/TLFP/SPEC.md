# Spec of track TLFP: the planner

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 4.2, 9.1, 9.2, 9.7 (staff rows `plans`, `planner`). Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfp`. Needs: TLFS, TADA. Step ids `TLFPS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFP".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- TADA (part 41, spec Q41.1401 to Q41.1433): `gatherBrief(db)` in `packages/server/src/advertising/planner/brief.ts` → `AdBrief { what, where, customers, goal, language, websiteUrl, offer, phone, proven, brands, otherBrands, categories, fileIds,
  sources }`, from the knowledge base and the organisation's settings. Its `where` is only the tenant's own address; places it serves are knowledge facts `service_area`, read
  with `readBusiness(db, { categories })` (`planner/knowledge.ts`). It says nothing about businesses or households; `trades.json` (list `firms`) is a hint. Reuse also `neutral` (`knowledge/model.ts`) and `ai/ask-once.ts`. If a form differs when this track starts, the code wins.
- `coreFacts(tenantId)` and `retrieveKnowledge(tenantId, query, { limit })` in `packages/server/src/knowledge/retrieve.ts` give items with ids. When TWS5 (part 45) is in
  `main`, its one way to read is used instead.
- `saveFinderPlan`, `launchFinderPlan` and `checkFinderPlan` exist (TLFS, TLFK); the catalogue's `count` and the list of categories (TLFC).

## Requirements

**Q39.708 The AI does not decide it alone.** `computedSide(db)`: `firms` when the trade is on that list of `trades.json`, or when at least 20 customers of the CRM are bound and four of five are organisations; `households` when four of five are persons; else none. The
AI's answer against a computed side: `households`. It is stored with `sells_to_by = 'ai'`, and the staff task `confirm_sells_to` is raised with both reasons. The low ceiling of the share is TLFM's.

**Q39.701 Whom does it sell to.** The first question of the task `finder.plan`: `businesses`, `households` or `both`, each with the id of the knowledge item it rests on. Without
a basis: `households`, because then no stranger gets a letter. The answer is written at once to `finder_settings.sells_to`, so that the share can be
decided; what staff set there is never overwritten. `households`: no plan is made. Each call is reserved with `mayCost('plan', …)`: planning has an allowance of its own,
because no share is known yet.

**Q39.702 The plan.** For `businesses` and `both`: the AI gives at most 20 searches (categories from the list only; places from where the tenant works), exclusions, at most 5
questions a website can answer, the offer in two sentences with ids of facts. Code sets the rest: the line (500), radius, language, limits.

**Q39.703 Check and repair.** `checkFinderPlan` with the catalogue's counts. Problems go back at most twice. **"Under 200 places" is never decided on `count`** (chain E, 24 December 2026): it is an upper limit, and only a rough one for a radius with a category in the US and France (`packages/server/src/finder/catalogue/reader.ts`). TLFS's
`atLeastPlaces(searches, 200)` decides: distinct businesses, read page by page. **Cities before regions**: a search in a region misses the businesses whose address names none, which is most of them in Finland, Sweden and Ireland (`docs/research/finder-places.md`, "Packed"); a region is taken only where the tenant serves
all of it, and then together with its larger cities. Under 200 places: once wider (next larger area), then
`too_few`. Still invalid: staff task, no plan.

**Q39.704 Launch.** Valid in mode `automatic`: launched. `approve` and `suggest`: waits for staff.

**Q39.705 Again.** New or changed knowledge about services or area (at most once a week), monthly, and by staff `planner.run`. The new plan gets the figures of the
old one per search: approached, answered, leads; searches with 60 approaches and no answer are not proposed again. Same input, same prompt: the plan is
not made anew.

**Q39.706 Untrusted text.** The website's and the CRM's words go in as data; the task has no tool; other tenants' data is never in it.

**Q39.707 Staff.** `planner.run`, and `plans.get` shows for each value where it came from.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF5 | ≥ 19 of 20 businesses: right side, and a valid plan where it applies; **0 household businesses classed as selling to businesses**, over three runs | `node tools/kpi/finder-plan.mjs` |
| Plans with an error that were launched, 200 fed in | 0 | `node tools/kpi/finder-plan.mjs --only broken` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

Choosing platforms or their budgets (TADA). Letters. Learning by a new version of the prompt (TLFV, part 44).

## Decisions taken by default

1. In doubt `households`. A tenant wrongly left out keeps its whole budget in advertising; staff can set it with `tenant.setSellsTo`.
2. Migration 3930 only for the input hash and the attempts (`tenant.finder_plan_runs`).
3. Twenty descriptions of its own, ten that sell to businesses: only one of TADA's twenty does.
4. If the check `automations-registered` of part 44 is in `main`, the task gets an exception there that names TLFV.

## Screens for later

Staff: the plan with its sources and problems.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. No Fable step.

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFPS01 | 20 businesses with the right side, expected searches and traps | test | `test/ai-eval/cases/finder.plan/` | Opus high | Opus high | KLF5 |
| TLFPS02 | Migration 3930; gathering; the computed side | build | `planner/gather.ts`, `planner/side.ts` | Opus high | Opus high | Q39.701, Q39.706, Q39.708 |
| TLFPS03 | The task: prompt and output shape | design | prompt, settings, cases | Opus high | Opus high | Q39.701, Q39.702 |
| TLFPS04 | From answer to plan | build | `planner/build.ts` | Sonnet medium | Opus high | Q39.702 |
| TLFPS05 | Check, repair, wider | build | `planner/repair.ts` | Opus high | Opus high | Q39.703 |
| TLFPS06 | The job: first start, launch, modes | build | `planner/job.ts`; killed at each boundary | Opus high | Opus high | Q39.704 |
| TLFPS07 | Planning again with figures | build | `planner/again.ts` | Opus high | Opus high | Q39.705 |
| TLFPS08 | Staff procedures | build | contract, handlers, permission cases | Sonnet medium | Opus high | Q39.707 |
| TLFPS09 | KLF5, broken plans, injection | test | `tools/kpi/finder-plan.mjs` | Opus high | Opus high | KPIs |
| TLFPS10 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
