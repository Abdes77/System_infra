# Spec of track TSI3: a growing share, watching, and the way back

Part 44 (`docs/REQUIREMENTS.md` section 18). The owner: "it replaces the old automation with no person saying yes but there
should be built in mechanisms that avoid failures and can restore a previous version as soon as a problem is detected" and
"the AI should monitor everything and our staff nothing". Design: `docs/design/part-44.md`; **read sections 4, 5, 6, 7.2, 7.3, 8.1 and
10 of it, nothing else.** Branch `claude/final-build-tsi3`. Needs TSI2 and TAB2 in `main`. Migrations 4420 to 4429. Steps
`TSI3S01` to `TSI3S14`.

After this track a version that is `ready` gets real cases, more and more of them, replaces the old one when it wins, and goes back
by itself when something is wrong.

## Where the track starts

- From TSI0: `choose`, `harm`, `harmOfTenants`, `shouldReturn`, `nextStep`, `STAGES`. **All rules are there. This track feeds them and
  does what they say; it writes no rule of its own.**
- From TSI1: `withVersion`, `automation_units`, `automation_totals`, the tick part `automations`, `putBack`. From TSI2:
  versions that are `ready`, staff limits.
- From TAB1 to TAB3, asked as P1 to P9 of design 8.1 (in short: a test about `automation:<key>`; the version of a unit is computed
  without a write and stays; the share can grow; a program can stop a test at once; results as totals per stage; one call
  for the verdict, valid when asked daily; `modeOf`; a function that a kind registers for applying and undoing). **Step 1 finds the real
  names; a missing point is reported to the chain session, not rebuilt.**
- Alerts: `defineAlertRule` (`packages/server-admin/src/fleet/alerts.ts`), `docs/HOWTO.md` "Add an alert rule". Warnings and
  critical alerts are e-mailed once. Subject kinds are a closed list in the database: use `platform`.
- `usage_daily` and others are not needed: health comes from this part's own totals.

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

**Q44.401 Tables.** `4420_automation_trials.sql`: `automation_trials`, `automation_problems`, the function
`automation_problem`, and `automation_state` extended by the open trial.

**Q44.402 Beginning.** The tick begins a trial for the oldest `ready` version when: no trial of that automation is open, `calm_until` is
past, nothing is frozen, and for the unit `tenant` at least 30 tenants take part. It fixes `means`: the old version's mean per
figure from the 28 days before; with fewer than 30 finished units the first 30 of the old version in the trial are used for
the mean and are not counted. Then it makes the test of part 43 and sets stage 1. Killed in between: the
next tick finds the trial without a test and makes it (the test's own key is the trial's id).

**Q44.403 Giving out.** `withVersion` asks part 43 for the arm only when a trial is open and the tenant takes part, then
calls `choose`. The unit's row keeps trial, stage and share **of the moment it was drawn**. `full` is set by the tick and
checked against the tenants' totals; up to one tick of units too many is accepted and named in the test.

**Q44.404 Alive.** Each tick that has read fresh totals sets `watched_until` to 15 minutes ahead. It does this last. A tick
that failed anywhere does not.

**Q44.405 The way back, at once.** `automation_problem` runs in one transaction on the platform: writes the problem, locks the row of the
automation, counts, applies the counting rules of design 5.4 (the numbers are read from one place that a test
compares with `shouldReturn`), and if the version has to go: the trial is `returned`; or, in use, `in_use`
becomes the last version that was in use and was not returned, else the base, and a trial in stage 4 ends; the version is `returned`; `rev` goes up; an
event. It answers `returned: true`. Repeating it changes nothing. The base stays, whatever is reported: alert
`automation_base_failing` (critical).

**Q44.406 The way back, by figures.** The tick reads the totals of days that changed since it last looked (each group at
most every 5 minutes), calls `shouldReturn`, and goes the same way.

**Q44.407 After it.** The test of part 43 is stopped (again by the next tick if that fails). Units on the returned version get the
other version with their next run. What waits in a queue asks `stillInForce` before it leaves. `calm_until`: 24 hours; the
second return in 7 days: 14 days.

**Q44.408 Going on.** `nextStep` once per tick and trial, compare-and-set. `replace`: `in_use`, `previous`, stage 4 with the share 90 in
one transaction, through the function registered with part 43, so that its record and its undo are complete.

**Q44.409 Grading while it runs.** Tenant job `automations.grade`: per open trial at most 50 finished units a day over all
tenants, half of each version, at most 5 per tenant; graded inside the tenant with its own route, by the judge of TSI2, without telling it the version. Only the
grade is kept. It is one of the at most four figures. Paid by the platform (`automation_ai_use`).

**Q44.410 Telling staff.** Rules `automation_replaced`, `automation_returned`, `automation_waits` (warnings; open for 7 days after
the event), `automation_watch_silent` and `automation_base_failing` (critical). Each names the automation, the two
numbers and the cause. Nothing waits for an answer.

**Q44.411 Staff.** `trials`, `trial`, `apply`, `stopTrial` of design 7.3. `apply` takes a version that `waits_for_staff`; stage 4 follows as always. A staff version
may be put in use without a trial only after the gate, with a reason, and stage 4 follows.

**Q44.412 The first automation, end to end.** `knowledge.extract`: a better version wins and is in use for all; a worse one goes back;
in a test with a clock that is moved on.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 3 the seven rules of design 5.7 with database, two workers, two ticks at once, killed processes | 0 broken, 0 counted twice or lost in 1,000 histories; each of 8 planted faults found | `node tools/kpi/automations-server.mjs --only KSI3 --gate` |
| KSI 4 the time to go back | touch and failures ≤ 1 s, for all of 5,000 tenants; figure ≤ 5 min after the totals; 0 acts begun later than 20 s after | `… --only KSI4 --gate` |
| KSI 5 a tick with 5,000 tenants, 10 trials, 60 days | ≤ 2 s; picking p95 ≤ 10 ms | `… --only KSI5 --gate` |
| KSI 6 normal pages while trials run | p95 ≤ 1.05 ×; 0 queries added | `… --only KSI6 --gate` |
| KSI 11 switches with trials open | 0 of 1,000 | `… --only KSI11 --gate` |
| KSI 1, KSI 2, K1, K2 | as before | their commands |

Run long measurements in parts beside each other; none needs more than about ten minutes.

## Out of scope

Any new rule for going back or on (change TSI0 and its proof first); naming a winner (TAB2); other automations.

## Decided by default

The counting rules exist twice, in SQL (at once) and in the package (proof), because a return has to happen in the transaction that
counts. A test runs 10,000 generated situations through both and compares.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI3S01 | What TAB1 to TAB3 give | docs | Names for P1 to P9; gaps to the chain session | Sonnet medium | none | all |
| TSI3S02 | Situations first | test | 40 stories with their right end (who gets which version, when it goes back), protected | Opus high | Opus high | Q44.402 to Q44.408 |
| TSI3S03 | Tables and the problem function | build | 4420, wrappers, lists; 50 callers at once; the comparison of SQL and package | Opus high | **Review F** (with S06: the way back) | Q44.401, Q44.405 |
| TSI3S04 | Beginning a trial | build | `trials/begin.ts` | Opus high | Opus high | Q44.402 |
| TSI3S05 | Giving out | build | `withVersion` with arms, `full` | Opus high | Opus high | Q44.403 |
| TSI3S06 | Watching and going back | build | `trials/watch.ts`, `watched_until`, `stillInForce`, calm times | Opus high | **Review F** (one review for S03 and S06) | Q44.404 to Q44.407 |
| TSI3S07 | Going on and replacing | build | `trials/next.ts`, the function for part 43 | Opus high | Opus high | Q44.408 |
| TSI3S08 | Grading | build | `automations.grade` | Opus high | Opus high (what leaves a tenant) | Q44.409 |
| TSI3S09 | Alerts and staff procedures | build | Rules, texts, contract, matrix rows | Sonnet medium | Opus high | Q44.410, Q44.411 |
| TSI3S10 | The first automation, whole | integrate | The test of Q44.412; seams repaired | Opus high | Opus high | Q44.412 |
| TSI3S11 | KSI 3 and KSI 4 | test | Histories with kills, planted faults, times | Opus high | Opus high (plants a fault of its own) | KPIs |
| TSI3S12 | KSI 5, 6, 11 and isolation | test | Size, pages, switches; K1, K2 inputs by an agent that did not see the work | Opus high | Opus high | KPIs |
| TSI3S13 | Review of the whole | review | Everything between a problem and the return; findings repaired at the cause; KSI 3 and KSI 4 again | Opus high | **Review F** of the whole track | all |
| TSI3S14 | Acceptance and documents | accept | As TSI1S12 and S13; the runbook page "An automation went back" | Sonnet medium | none | all |
