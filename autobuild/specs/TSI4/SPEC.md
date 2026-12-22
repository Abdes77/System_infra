# Spec of track TSI4: the improver

Part 44 (`docs/REQUIREMENTS.md` section 18). The owner: "our own automation that will be designed to upgrade existing automations will try to create a
better version or a fork and try it and when it beats the version that is used it will replace it". Design:
`docs/design/part-44.md`; **read sections 3, 5.1, 5.3, 5.9, 6, 7.1, 7.3 and 14 of it, nothing else.** Branch `claude/final-build-tsi4`. Needs TSI2 in `main`
(not TSI3: the improver ends where a version is `written`). Migrations 4430 to 4439. Steps `TSI4S01` to `TSI4S10`.

The improver is one automation of the owner's company, run from the admin app. It picks an automation, writes a better
version, tries it on the cases it may see, and hands the best one to the gate of TSI2. From there on it is a version like any other.

## Where the track starts

- From TSI2: `automation_cases` (`learn`, `held`), `runCase`, the judge, `automation_case_runs`, `automation_ai_use`, the gate, `stepConversation`.
- From TSI1: the tick part `automations`, `automation_totals`, `automation_events`.
- `askModel({ task, system, messages, output, maxOutputTokens, abortSignal })` with a zod schema in `output` gives `turn.object`. Tasks are in
  `packages/server/src/ai/tasks.ts`; `tools/checks/ai-tasks.mjs` guards their settings; `docs/HOWTO.md`, "Add an AI task". The admin app calls the
  model already (`packages/server-admin/src/procedures/templates-ai.ts`).
- Open source was looked at (design 1.2): nothing is taken. The idea is that of GEPA (MIT), written anew: read what went wrong,
  propose a change, keep what is better.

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

**Q44.501 What it reads.** The version in use and up to 10 earlier attempts of the automation (parts, grades, codes, how they ended); the
`learn` cases with answers, failed checks and the judge's reasons; of the `held` cases only the mean grade; totals over all tenants by
code, and only when at least 3 tenants are in them; the declared parts with purpose and range; the names of the limits.
**Never**: a record, a past case, an answer to a real person, a tenant's id or name, a platform's advertising figure. The function that
builds its request takes a type without such a field, and lives in a file that may not import `getTenantDb` (a dependency rule).

**Q44.502 What it writes.** Values for open parts, as `{ parts: { key, value }[], fork: boolean, idea }`. `idea` is at most 200
characters for staff. A version changes at most 3 parts; a fork may change all and may start from any version that is not
`refused` or `returned`. Everything passes `checkContent`; a refusal is told back once, then the proposal is dropped.

**Q44.503 One attempt.** Saved after every call in `automation_attempts`; each job makes at most one call to the model of at most 15 seconds
(`staff.automations.improve`):

1. *Pick* the automation: improver on, no open attempt, no version `checking`, `ready`, on trial or `waits_for_staff` (those end by themselves, TSI3), not calm, and **no `obstacle`** on the automation's row (`too_few`, `not_released`, `early_figure_too_rare`, `never_touched`; written daily by TSI3, empty until TSI3 exists). `improver_rest_until` must be past (90 days after a trial that ended with `too_few_figures`). `no_mean_yet` does not hold it back: the grades for the mean are only made when a version is `ready`. So it writes nothing that cannot be tried; the one whose
   last attempt is longest ago. None comes first.
   Then the version in use runs once on all `learn` cases it has no result for (the gate runs `held` only).
2. *Write* 3 proposals, one of them a fork in every third attempt.
3. *Sieve* on 12 `learn` cases, the ones the version in use did worst on and 4 at random; the results of the version in use are there already.
4. *Improve* the best one once more with what still went wrong, and sieve again.
5. *Hand in* if it is better than the version in use on the learn cases (mean higher, more cases better than worse):
   version with origin `improver`, `written`, the gate begins. Else the attempt ends as `nothing_better`.

**Q44.504 New cases.** At most once a month per automation it writes up to 10 new invented cases for codes that are frequent in the
totals and rare in the cases. They pass the same check and the same schema (strings and numbers, no patterns) as cases in code and go into **`learn` only**. It never writes, moves or marks a `held` or `must` case: whoever is
graded does not write the exam. When 20 candidates have been judged on the `held` cases of an automation, staff get one alert that new ones are due; the fixed core stays, and work goes on.

**Q44.505 It cannot help itself.** The improver, the judge, the watcher and the gate are not registered as automations. It has
no procedure or function to change a state other than handing in, no way to a limit, mode, share or switch, and cannot write a case other than into `learn`. A test lists the exports it can reach.

**Q44.506 Money.** Every call goes through `paidCall` of TSI2 with the purpose `improver`, which may use 50 % of the month's amount (design 5.9). Refused: no attempt begins, a running one waits for the next month.
`improver.set({ on })`, off at first; the amount is `spending.set` (TSI2), one for everything.

**Q44.507 Text in cases is data.** Answers and reasons are framed as data in the request; an instruction inside them has no effect
because the answer is only values for parts, checked by code.

**Q44.508 Staff.** `improver.get`, `improver.set`, `improver.attempts` (idea, parts that differ, grades, end, cost).

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| The loop with the stand-in model: ends right, killed after each call, run twice | 200 of 200 attempts; no version handed in twice | `node tools/kpi/automations-server.mjs --only KSI3 --part improver --gate` |
| KSI 7 marks from tenants in its requests | 0 | `… --only KSI7 --gate` |
| Its share of the month's amount | passed in 0 of 200 | with KSI 13's tool, `--part improver` |
| KSI 10 ten versions weakened on purpose | ≥ 7 improved on the unseen cases; ≤ 10 US dollars each | `pnpm ai:eval --task automations.improve --live`. **Only with the key.** Without it the track reports "not measured" and `docs/HUMAN_TODO.md` gets the line |

## Out of scope

Trials (TSI3), cases for inbox and advertising (TSI5, TSI6), changing code or tools, a version for one trade.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI4S01 | Names and weak versions | test | Names of TSI2 checked; ten weakened versions of `knowledge.extract` and what makes each weak | Opus high | Opus high | KSI 10 |
| TSI4S02 | Table, settings, task | build | 4430, the task `automations.improve` (entry, settings, case folder `cases/automations-improve/` with its own reader, as `workflow.step` has), `improver.*` procedures | Sonnet medium | Opus high | Q44.506, Q44.508 |
| TSI4S03 | What it reads | build | `improver/view.ts`, the dependency rule, marks in every source | Opus high | **Review F** (what leaves a tenant; what it can reach) | Q44.501, Q44.505, Q44.507 |
| TSI4S04 | The instruction | design | `improver/prompt.ts`: how to read failures, what a small change is, what a fork is; five worked examples | Opus high | Opus high | Q44.502 |
| TSI4S05 | The attempt | build | `improver/attempt.ts`, the job, saving, kills | Opus high | Opus high | Q44.503 |
| TSI4S06 | New cases | build | `improver/cases.ts`, only into `learn`, the alert | Opus high | Opus high | Q44.504 |
| TSI4S07 | The amount and the switch | build | `paidCall` everywhere, waiting for the next month | Sonnet medium | Opus high | Q44.506 |
| TSI4S08 | Whole, with the stand-in | integrate | A weak version is improved, passes the gate and is `ready` | Opus high | Opus high | all |
| TSI4S09 | Measurements | test | The runner behind `pnpm ai:eval --task automations.improve`, the loop, KSI 7, KSI 10 (live only with the key), K1, K2 | Opus high | Opus high | KPIs |
| TSI4S10 | Acceptance and documents | accept | As TSI1S13 and S14; the line for `docs/HUMAN_TODO.md` of design section 14 | Sonnet medium | none | all |
