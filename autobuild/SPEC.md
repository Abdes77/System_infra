# Spec of track TAB4: the AI proposes, starts and reports tests

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17: "The AI proposes and starts tests by itself; staff do not have to launch them. Staff can also start one"; the owner: "it should run small tests and show the results to our staff"). Design:
`docs/design/part-43.md`; **read sections 3, 4, 5.4 to 5.6, 6, 7.3, 7.4, 7.6 and 10 of it, nothing else.** Branch `claude/final-build-tab4`. Needs TAB2 and TAB3 in `main`. Migrations 4330 to 4339. Steps `TAB4S01` to `TAB4S09`.

After this track the platform finds things worth testing by itself, writes a version, starts a small test when that is allowed and can teach something, and tells staff in plain words what came out.

## Where the track starts

- From TAB3: `startGate`, `policyOf`, `limits`, `decide`, alerts `experiment_waits`, `experiment_applied`, `experiment_returned`. From TAB2: `forecast`, `baselineOf`, `reportOf`, the ticks. From TAB1: `createPlatformTest`, `createTenantTest`, `TestKind.propose` (type
  `Proposer`, declared there and filled in here).
- The model: `runModelSteps` (`packages/server/src/adapters/model.ts`), tasks in `packages/server/src/ai/tasks.ts` (`AI_TASKS`, `AI_TASK_SETTINGS`), `costOf(model, usage)` (null for an unknown model), `ModelUnavailableError`, `stepsModelReady()`, `setMockFixtures` for tests.
  `packages/server-admin/src/procedures/templates-ai.ts` calls the model without a tenant. `docs/HOWTO.md`: "Add an AI task".
- The kinds of TAB5 (plan, price, offer) and TAB6 (text) may or may not be in `main`: each brings its own `propose`. This track is proven with the stand-in kinds. Kinds of the family `automation` are left out: the improver of part 44 (TSI4) writes their versions, TADX writes advertisements.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. The track builds its own two screens (docs/REQUIREMENTS.md section 23). A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.401 What a kind gives.** `Proposer`: `subjects()` (what could be tested now), `facts(subject)` (the version in use, what may be changed, texts for the model; at most 8,000 characters), `shape` (a zod schema of one version's content), `prepare(content)` (makes the `ref`, for example a new
price; called when the test is made, never for one that is refused or `too_few`; twice makes one), `about` (one sentence on the kind for the model).

**Q43.402 What the model sees, and never sees.** Its input is `about`, `facts`, the limits with their values, the results of earlier tests on this subject (numbers and contents) and the forecast. **For platform kinds never a record, name, address or text of a tenant or a visitor.** For a tenant's kind only
that tenant's own version and results, on that tenant's route (`routeOf(features)`), and the proposal stays in the tenant as a draft test. The text of a version is data between marks, not an instruction. The answer has to fit `shape`; else once more with the problems named, then `refused`.

**Q43.403 From answer to test.** In this order, each result in `experiment_proposals`: the shape; not tried before on this subject (`sha256`); `checkFacts` for the act `use` (`refused`, with the codes); the forecast (`too_few` when 50 % cannot be found within `maxDays`); then `prepare`, create, start
with origin `ai`, two versions, and a share of `min(50 %, test_share_most)`; without a value 20 %. **Without a complete list** the test starts and staff see its result first (requirements, section 17); but for a price or an offer the start needs a staff member's confirmation, so the draft test is made (so that it has a `rev`), the proposal gets the state `waits`, with its amounts, and the alert
`experiment_proposal_waits` (info), and of plans only those that staff made are tested. **The model decides nothing: it writes a version and a reason. Whether a test starts, wins or goes back is
arithmetic.**

**Q43.404 When.** Fleet part `experiment-proposals`, once a day, at most 5 proposals a day over all kinds, each subject at most once in 7 days; not while a test on the subject is open, not in the 30 days after one was returned, not when `off`. For tenants: in the hourly tick, one subject a week and tenant, only for
kinds with `propose`. Work is saved after the model's answer, so a killed process neither asks twice nor starts twice (`key` of the test is the proposal's id).

**Q43.405 Money.** Task `experiments.propose` (model `default`, effort `high`, 4,096 output tokens). Cost is added to `experiment_ai_use` before the answer is used; an unknown price counts as 1 US dollar. `month_most_micro_usd` starts at 50 US dollars; when it is reached nothing is asked until the next month
(alert `experiment_ai_month`, info). `on` starts true, and does nothing until a kind has `propose`. Tenant proposals are paid by the platform too and do not touch the tenant's daily number.

**Q43.406 Telling the result.** `resultText(report, lang)`: sentences from the catalog (`packages/server-admin/src/experiments/locales/en.json`) filled with the figures: what was tested, how many saw each version, the figure of each, how sure it is, what was done or is asked, and in plain words when
it could not be decided ("not enough signups; at this pace it would take 14 months"). **Every result about money carries both leads and this sentence, in plain words:** "This counts what companies pay up to {{cap}} each. It does not show what the largest companies do: a version can win here and still earn less from them. With all but the very largest amounts counted in full, the difference is {{uncutLead}}." When the two
leads differ by more than the tolerance: "The two figures do not agree, so nothing was changed. Look at the largest customers before you decide." **No sentence is written by the model**, so no figure can be wrong. The reason of the proposal is shown apart as the AI's words. Procedure `experiments.results` (last 90 days, newest first); the alert of TAB3 links to
it. Nothing waits: a result nobody reads for 30 days is closed (`declined`).

**Q43.407 Staff.** `proposals.list`, `proposals.decide` (start one that is `too_few` or `waits`, with `confirm: { codes, rev }` as `limits_missing` answered them, passed on to the start, which refuses `changed_since` when the draft was replaced meanwhile; or decline, which stops the draft; a refused one cannot be started; one that waits 30 days is declined), `ai.get`, `ai.set` (on, amount).

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 11 200 generated answers of a model (100 break a limit, 20 try instructions, 20 repeat old versions, 20 are malformed), with complete, incomplete and empty lists: started although forbidden, or a price or offer started without a staff member's confirmation, or with the confirmation of other amounts; 1 planted fault, "draft replaced after the amounts were shown" | 0; found | `node tools/kpi/experiments.mjs --only KTB11 --gate` |
| Proposals asked twice or tests started twice with a killed process | 0 in 200 histories | `… --only KTB11 --part kills --gate` |
| Marks planted in the records of two tenants that turn up in a request for a platform kind | 0 | the track's tests |
| Live: share of answers that pass the shape and the limits at the first try, on 20 cases | recorded, target ≥ 90 % | `pnpm ai:eval --task experiments.propose --live`; **needs the key**; without it "not measured" |

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

Versions of automations (TSI4) and advertisements (TADX); the `propose` of plan, price, offer (TAB5), text (TAB6), sites (TWS6); a chat with staff about results (part 46).

## Decisions taken by default

Two versions per test of the AI, because each further version needs more visitors. 20 % for the new version when staff wrote no other number: "small tests".

## Screens

Changed at planning, 25 December 2026: docs/REQUIREMENTS.md section 23 wins. *Proposals of the AI* (`proposals.*`, `ai.*`) and *Results* (`experiments.results`) are built by step TAB4S07c.

## Step outline

Replaced by `plan.json` (23 steps) and `PLAN_REVIEW.md`; the table below is the outline the plan was made from.


| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB4S01 | Stories first | test | 20 stories from facts to test, with kills; the 200 answers of KTB 11; protected | Opus high | Opus high | Q43.401 to Q43.405 |
| TAB4S02 | Tables and settings | build | `4330_experiment_proposals.sql`, lists | Sonnet medium | none | Q43.405 |
| TAB4S03 | Asking the model | build | `propose/ask.ts`, the task, cases for `ai-eval` | Opus high | with S05 | Q43.401, Q43.402 |
| TAB4S04 | From answer to test | build | `propose/enter.ts` | Opus high | Opus high (no way round the gate) | Q43.403 |
| TAB4S05 | When, and in tenants | build | the fleet part (name `experiment-proposals` in `FleetPartName`), one step in the tenant tick; then the review with S03 | Opus high | **Review F** (a tenant's versions and results given to the model, on which route, and what stays in the tenant) | Q43.404, Q43.405 |
| TAB4S06 | Telling the result | build | `result-text.ts`, catalog, `results`; 15 reports with their exact text | Sonnet medium | Opus high (is each sentence true) | Q43.406 |
| TAB4S07 | Staff procedures | build | contract, handlers, matrix rows, alert | Sonnet medium | none | Q43.407 |
| TAB4S08 | KTB 11, planted marks, K1 | test | generators, kills | Opus high | Opus high | KPIs |
| TAB4S09 | Acceptance and documents | accept | full `pnpm verify`; `ARCHITECTURE`, `HOWTO` "Let the AI propose tests for a kind", `HUMAN_TODO` 43-4, `DECISIONS`, `UI_DEFERRED` | Sonnet medium | none | all |
