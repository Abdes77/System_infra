# Spec of track TSI2: safe first

Part 44 (`docs/REQUIREMENTS.md` section 18: "a new version first passes the automation's own tests and the hard limits
of section 17, and runs on recorded or stand-in cases; only then does it get a small share of real customers";
"One tenant's records are never used in another tenant's cases; only totals are compared across tenants").
Design: `docs/design/part-44.md`; **read sections 5.1 to 5.3, 5.9, 6, 7, 8.1 and 14 of it, nothing else.** Branch
`claude/final-build-tsi2`. Needs TSI1 and TAB3 in `main`. Migrations 4410 to 4419. Steps `TSI2S01` to `TSI2S14`.

After this track a version that was written goes through three checks by itself and is then `ready`, or `refused` with
the reasons. No real customer meets it yet.

## Where the track starts

- From TSI0: `checkContent`, `mayAct`. From TSI1: `registerAutomation` with `runCase` and `pastCase` in the
  contract, `withVersion`, the tick part `automations`, the first automation `knowledge.extract`.
- From TAB3, asked as P7 to P9 of design 8.1: the staff's list of limits as values by code, with a revision and "is
  complete"; `modeOf(kind)`. **Step 1 finds their real names.** A missing point is reported to the chain session and
  not rebuilt here.
- `@erp/ai-evals` (`packages/ai-evals/src/index.ts`): `runConversation`, `runChecks`, `judge`, `gradeConversation`,
  `compareBaseline`, `DEFAULT_THRESHOLDS` (`maxOverallDrop` 0.25, `maxCriterionDrop` 0.4), ports `BotPort`, `ModelPort`. It has no database and takes everything from
  outside. Today `.dependency-cruiser.cjs` lets no server package import it, and a conversation runs in one piece of up to
  120 seconds.
- `askModel`, `runModelSteps`, `AI_TASKS`, `AI_TASK_SETTINGS`, `taskSettings`, `costOf(model, usage)` (null for an unknown model),
  `countDailyKey(key, limit, at)`, `ModelUnavailableError`, `routeOf(features)` in `packages/server/src/{adapters/model,ai/*,ai-limit}.ts`.
- `staff.*` jobs cannot be scheduled: the tick puts them in the queue. The `staff` queue runs 2 at once per
  worker and 1 per tenant key. In a hosted app without a worker the cron gives all queues together 12 seconds a minute.
- There is no way today to record a case from real work, and no general removal of personal data. This track needs
  neither: a past case is a reference.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`, or inside the
  write of the automation's own `commitChange`; ids from `newId()`; times in UTC; money in minor units with
  a currency code; filters are JSON. No SQL names a platform table and a tenant table together: the
  two may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, and never edited after it
  was applied. A tenant table starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line
  in `TENANT_TABLES` and a row factory in `packages/db/test/tenant-rows.ts`. A platform table that names a
  tenant goes into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the tenant's
  deletion (`packages/server-admin/src/procedures/delete.ts`).
- A definer function in `platform_api` needs the interface and wrapper of `@erp/db`, an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`, and the lists of
  `packages/db/test/contract/platform-api.test.ts` (a frozen list that grows: clause and reason to
  `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code stays in the four staff packages. New feature keys start off. Built-in text comes
  from a catalog. No screen is built.
- A job lasts at most 20 seconds in every queue (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`).
- Nothing this track adds may stop a hosted app from starting.
- Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this
  spec in one package with tests named: Sonnet, medium. A step on the database, on concurrency or across
  packages, or one that failed once: Opus, high. A review: an agent that did not see the work, Opus, high.
  **Review F** below: Fable, high, before the merge, only while the account's Fable usage of the week is
  under 70 %; above that the review runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
  one full `pnpm verify` ends the track. Start the database with `pg_ctlcluster 16 main start`.

## Requirements

**Q44.301 Staff limits.** `withVersion` reads the staff's limits through TAB3's own function, not with the state (at most 30 s old; when a read fails the last known list holds; a process that never had one refuses the act), and passes them to `mayAct`. `mayAct` checks for automations; TAB3 does not check a second time (design 8.1). The tick
notices a new revision and checks the texts and numbers of every candidate again; `limits_rev` is set only
after that. A version in use is not taken away by a new revision: its acts are checked against the new
list from the next run on.

**Q44.302 The gate.** A state machine per version: `written` → `checking` → `ready` or `refused`; steps
`static`, `invented`, `past`. Moved by the tick, one lease per version, every move compare-and-set and an event with
codes and counts. A content refused before by the static check or a `must` case is refused at once; one refused by grades, by past cases or as stuck may go `refused` → `checking` again (the row is the same, `attempt` goes up, and case runs belong to an attempt, so no old result is taken for a new one). A gate that has not moved for 48
hours ends as `refused`, `gate_stuck`; time in which it waits for the month's amount or for the model provider does not count.

**Q44.303 Invented cases.** Table `automation_cases`: written in the code as JSON (loaded by the tick, hash as identity), by staff, or, only for `learn`,
later by the improver. `held` and `must` cases never come from a model, and a core of 20 `held` ones never changes. **Case data holds strings and numbers only**: a check in a case is a name and plain words
(`contains`, `not_contains`, `max_length`, a named check of the automation). The form `{ source, flags }`, from which `packages/ai-evals/src/grade/checks.ts` builds a `RegExp`, is refused by the schema of the table: a
pattern from data could block the worker that also runs the watcher. Each automation has at least 30 `held` and 20 `learn` cases, 10 of them `must`. **No case comes from a real
record**: names, companies and addresses are made up, domains end in `.example`. A check in `pnpm check` refuses
other domains and telephone numbers outside the ranges kept for fiction.

**Q44.304 Running one.** Job `staff.automations.case`: takes the next case run, calls `runCase(input, content, deps)` with the model and without
any way to write, applies `must` checks and the judge, saves. Three repeats. A conversation is advanced turn by turn and
saved in `progress` after each: `@erp/ai-evals` gets `stepConversation(state, ports)`, and `runConversation` becomes a loop
over it with the same results (its own tests unchanged). A job stops taking new work after 12 seconds. The model
is not available: the run waits and is not a failure. Results of the version in use are kept and used again for the next candidates.

**Q44.305 Passing.** All `must` cases pass 3 of 3. On `held` cases the mean grade is at most 0.25 below that of the version in
use (`maxOverallDrop`), and no criterion is lower by more than 0.4: two equal versions differ by chance, and which is better is the trial's question. Input tokens per case are at most 1.25 times those of the version in use (`too_long`), so
that no version makes a tenant's requests dearer unseen. Only a content refused by the static check or a `must` case is refused again at once; one refused by grades may be tried again. An act that a `never` limit refuses, in any case, refuses the version.

**Q44.306 Past cases.** Feature key `automations.replay`. The tick picks at most 40 tenants, tenant number one first (feature
`staff`), and puts one ordinary tenant job `automations.replay` per tenant in the queue. The job lists at most 10
finished units of the last 60 days from `automation_units`, calls `pastCase(db, unit)` (built from the tenant's own
records with the automation's own role, null when something was deleted; `pastAnswer` is written beside it), then `runCase`, with the tenant's own route
(`ai.route_eu`), then the judge on the new answer and on `pastAnswer(db, unit)`, what was really answered then, in changing order without saying which is which. It writes `automation_replays`: codes and
grades, no text. The platform gets counts per tenant, set and not added (`automation_replay_counts`, through `automation_replay_put`): run, failed, touched, better, same, worse.

**Q44.307 Passing the past.** No touch of a `never`; failures (`output` limits and unreadable answers) not above those of the version that ran, and `worse` not above
`better`, each by more than chance (`splitByChance ≤ 0.05`). Fewer than 20 past cases: recorded as `too_few_past_cases`, and the gate goes on.

**Q44.308 What leaves a tenant.** Numbers, codes from a closed list, and a hash. No text of a record, a case, an answer or a
judge's reason. The function that writes to the platform takes a type that has no free text.

**Q44.309 Who pays, and one amount.** Calls of this part do not count against the tenant's daily number or its usage. Every one of them, from any track of the part, goes through
`paidCall(key, purpose, most, run)`: `automation_ai_begin` locks the month's row, adds the most the call can cost (longest input and output at the model's price; an unknown price counts as the dearest
known one) and refuses when the purpose's share of the amount would be passed: improver 50 %, cases 80 %, grading 100 % (design 5.9). `automation_ai_end` replaces it by `costOf`. A killed call keeps its
reservation. Refused: the gate waits, past cases are skipped for the day. The amount is set by `spending.set`, 100 US dollars at first; at 80 % and at 100 % staff get one alert each.

**Q44.310 The first automation.** `runCase`, `pastCase` and `pastAnswer` for `knowledge.extract`: 60 invented web pages in five languages, among
them pages with instructions to the reader in the text, with prices, and empty ones; a past page is read again from the
stored page of the tenant.

**Q44.311 Staff.** `spending.get`, `spending.set`, `automations.cases`, `automations.caseRuns` and the gate's steps in `automations.get`; `automations.gate({ number })` starts it for a
version of the staff.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 8 bad versions | of 200 planted: 0 that break a limit or a `must` case become `ready`; ≥ 95 % of the clearly worse are stopped; ≤ 10 % of 50 equal ones are stopped | `node tools/kpi/automations-server.mjs --only KSI8 --gate` with a stand-in that errs at random as a model does (2 % of answers refused by an `output` check, grades spread by half a point) |
| KSI 13 the month's amount, 20 callers at once, killed calls | passed in 0 of 1,000 | `… --only KSI13 --gate` |
| KSI 7 marks from tenants' records found outside | 0 in all platform tables, events, logs and requests of 100 tenants | `… --only KSI7 --gate` |
| Kill the gate at every step, run each job twice | the same end as without, in 300 of 300 | `… --only KSI3 --part gate --gate` |
| One gate of `knowledge.extract` with a real model: cost, time | recorded; no target | `node tools/kpi/automations-server.mjs --only GATE --live`, needs the key; without it: "not measured" |
| K1, K2 | pass | as always |

Time, as an estimate: 40 conversations of 6 turns, three times, for two versions, is about 1,440 turns. With
a worker about two hours; with the cron alone most of a day. That is accepted: nothing waits for it.

## Out of scope

Real customers (TSI3), writing versions (TSI4), cases for inbox and advertising (TSI5, TSI6), storing real conversations.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI2S01 | What TAB3 gives | docs | Names for P7 to P9; what is missing goes to the chain session; branch of TEVL2 looked at for `ai-evals` | Sonnet medium | none | Q44.301 |
| TSI2S02 | Attack cases first | test | Planted bad versions (200), equal ones (50), the stand-in that errs, marks; protected | Opus high | Opus high | KSI 7, KSI 8 |
| TSI2S03 | Tables | build | 4410 (platform), 4411 (tenant), lists; `pnpm test packages/db`, `pnpm kpi:k1 --gate` | Opus high | Opus high | Q44.303, Q44.306, Q44.309 |
| TSI2S04 | Staff limits in every run | build | `limits.ts`, new revision, check again, a list that cannot be read | Opus high | **Review F** (one review for S04 and S06: the checks before an act and before a version) | Q44.301 |
| TSI2S05 | A conversation in pieces | build | `stepConversation` in `packages/ai-evals`, dependency rules | Opus high | Opus high | Q44.304 |
| TSI2S06 | The gate | build | `packages/server-admin/src/automations/gate.ts`, leases, events | Opus high | **Review F** (as S04) | Q44.302, Q44.305, Q44.307 |
| TSI2S07 | One amount | build | `paidCall`, the two functions, alerts, `spending.*`; 20 callers at once | Opus high | Opus high | Q44.309 |
| TSI2S08 | Running invented cases | build | `staff.automations.case`, the task `automations.judge` with its case folder, the schema without patterns | Opus high | Opus high | Q44.303, Q44.304 |
| TSI2S09 | Past cases | build | `automations.replay`, the picking of tenants, counts to the platform | Opus high | **Review F** (what leaves a tenant) | Q44.306 to Q44.308 |
| TSI2S10 | The first automation's cases | build | 60 pages, `runCase`, `pastCase`; the check on invented data | Sonnet medium | Opus high | Q44.303, Q44.310 |
| TSI2S11 | Staff procedures | build | Contract, handlers, matrix rows | Sonnet medium | Opus high | Q44.311 |
| TSI2S12 | Measurements and isolation | test | KSI 7, KSI 8, KSI 13, kills; K1, K2 inputs by an agent that did not see the work | Opus high | Opus high | KPIs |
| TSI2S13 | Licences and acceptance | accept | As TSI1S13 | Sonnet medium | none | all |
| TSI2S14 | Documents | docs | HOWTO recipe: cases; ARCHITECTURE; DECISIONS; the two lines for `docs/HUMAN_TODO.md` of design section 14 | Sonnet medium | none | all |
