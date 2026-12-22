# Spec of track TSI3: a growing share, watching, and the way back

Part 44 (`docs/REQUIREMENTS.md` section 18). The owner: "it replaces the old automation with no person saying yes but there
should be built in mechanisms that avoid failures and can restore a previous version as soon as a problem is detected" and
"the AI should monitor everything and our staff nothing". Design: `docs/design/part-44.md`; **read sections 4, 5, 6, 7, 8.1, 10
and 14 of it, nothing else.** Branch `claude/final-build-tsi3`. Needs TSI2 and TAB2 in `main`. Migrations 4420 to 4429. Steps
`TSI3S01` to `TSI3S17`.

After this track a version that is `ready` gets real cases, more and more of them, replaces the old one when it wins, and goes back
by itself when something is wrong.

## Where the track starts

- From TSI0: `drawOpen`, `choose`, `harm`, `harmOfTenants`, `splitLeast`, `shouldReturn`, `nextStep`, `stageMost`, `STAGES`. **All rules are there. This track feeds them and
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

**Q44.401 Tables.** `4420_automation_trials.sql`: `automation_trials`, `automation_trial_tenants`, `automation_problems`, `automation_split_least` (filled from `splitLeast` for the shares 5, 15, 50 and 90; for tenants as units the tick adds the real share of each stage), the functions
`automation_draw` and `automation_problem`, and `automation_state` extended by the open trial and the database's time.

**Q44.402 Beginning.** The tick begins a trial for the oldest `ready` version when: no trial of that automation is open, `calm_until` is
past, nothing is frozen, no version in use touched a `never` limit in the 28 days before (counted from the newest version from code), an automation with `needsRelease` is released, `stageMost` is not null, and for the unit `tenant` at least 134 tenants take part whose `before` is not zero for the early figure and for the winner's. A trial that cannot begin leaves an event with the reason, once, and the reason in `automations.obstacle`; a trial that ended with `too_few_figures` sets `improver_rest_until` 90 days ahead (a column of its own: it holds back the improver only, not a version that is `ready`, and the daily look does not overwrite it); the tick looks once a day for every automation, also without a `ready` version, and clears it when it is gone. It fixes `means` from the
automation's units **before anything is drawn**, whichever version in use ran them: for the early figure and the winner's at least 30 units finished in the last 28 days (or in the figure's own time, if longer); for a grade it has 60 finished units graded first. Without them the trial does not begin
(`no_mean_yet`). Another figure without 30 units (drafts accepted, where all replies are automatic) is left out of this trial. The first `ready` version held back by a named obstacle for 30 days becomes `waits_for_staff`, and `ready` again when the obstacle is gone; waiting behind another trial does not count; whatever
`waits_for_staff` ends after 90 days as `undecided` (design 5.5). For tenants as units it writes the order (`tenantOrder`) and their number. Then it makes the test of part 43 and sets stage 1. Killed in between: the
next tick finds the trial without a test and makes it (the test's own key is the trial's id).

**Q44.403 Giving out.** A unit that has a row of the open trial keeps its arm: the tenant's row decides, no other place. A new unit: `drawOpen`; when open, the arm from part 43 with the present share; then
`automation_draw(trial, arm)`, which locks the automation's row shared and then the trial's row, refuses when the stage changed, the most is reached or the draw was closed, and counts. **Lock order everywhere: automation, then trial.** For a grade as early figure the tick closes the draw of stage 1 when the tenants' totals report 60 `pairs`, for both arms at once; the most is 360. Closed is written (`draw_closed_at`) and opens again only with the next stage. **Refused or not open: the old version, no arm, not counted, for either arm.** The
new unit that reaches the most closes the draw for both arms in the same moment. The row keeps trial, arm, stage and share of that moment. For tenants as units nothing is drawn: the arm is the tenant's place against `tenantsOnNew(stage)`; a tenant that moves gets a new row with the arm `new`, and from then on only that one is used. A tenant that leaves, stops the automation or switches trials off counts with the worst change for the version it had, at the end of the stage in which it left, and has no arm afterwards. A process killed between the draw and the row draws again later.

**Q44.404 Alive.** Each tick that has read fresh totals sets `watched_until` to 15 minutes ahead. It does this last. A tick
that failed anywhere does not. It does not either when counted units in the totals are fewer than the draws older than one hour by more than 10 % and by at least 10 (`totals_missing`, a warning; a few draws lost by kills do not stop a trial): what is not seen is not given out. The part stands before `health` in the fleet
tick and has 2 seconds of its own.

**Q44.405 The way back, at once.** `automation_problem` runs in one transaction on the platform: locks the row of the
automation, then that of an open trial, writes the problem with stage, share and whether the unit was counted, counts **different units** (design 5.4), and decides with whole numbers only: a touch; the table `automation_split_least` for the present stage, counted units only, for failures, for `most` and for each quiet reason (kind `quiet`, which counts for no burst); `burst_least` for the version in use, from the first day of stage 4. If the
version has to go: the trial is `returned`; or, in use, `in_use`
becomes the last version that was in use and was not returned, else the base, and **any** open trial of the automation ends (in stages 1 to 3 its candidate is `ready` again); the version is `returned`; `rev` goes up; an
event. It answers `returned: true`. Repeating it changes nothing. The base stays, whatever is reported: alert
`automation_base_failing` (critical) when it bursts or touches a `never`; a burst is asked for `elsewhere` first, so that the version returned before is freed also when the base was put in use. The tick writes `burst_least` once a day with the package's `burstLeast`: 3 times the highest number of different failing units in any 10 minutes of the last 7 days (from `automation_problems`, kept 15 days: the 7 latest days without any burst, also one that sent nothing back; when at least 4 of the last 7 calendar days had one, no day is left out, asked afresh each day), at least 10, at most half as much again as the day before, null
while the automation has run for less than 7 calendar days. **Burst and `highest` leave out, in each 10 minutes, the tenant with the most failing units**, unless only one tenant used the automation in the last 7 days (`burst_all`, set once a day). **A burst of the version that a burst put in use** (`burst_put_in_use`, within 96 hours of `burst_last_at`, which each burst renews) sends nothing back: alert `automation_fails_elsewhere` (critical), and the version the first burst returned (`burst_returned`) becomes `ready` again when 96 hours have passed since the last burst: the tick does it, and until then no trial begins. One from code leaves `returnedBases` with that and comes back as Q44.202 says. A version returned for any other cause stays `returned`.

**Q44.414 One tenant alone.** Every minute the tick groups the failing units of the last 10 minutes **whose `number` is the version in use** (not those of a version that just went back, nor a candidate's) by tenant, whether it takes part in trials or not. At least 10, and at least 3 times that tenant's own worst 10 minutes of the last 7 days (`automation_problems`, index on key, tenant, time): it sets the tenant's switch `base` for this automation with
`auto_base_for` the version in use and `auto_base_until` in 14 days, writes an event, and raises the warning `automation_base_for_tenant`. It ends when another version comes into use. Base in use already, or the base is in `returnedBases`: only the warning. **Not alone**: when `max(3, 5 % of the tenants that used the automation in these 24 hours)` tenants (2, while fewer than 10 use it) got it for the same version within 24 hours, the version goes back with the cause `burst`, by the same function and with the same rule for `elsewhere`. Only one tenant uses the automation (`burst_all`): nothing here, the burst decides. A tenant that is a unit of an open trial counts as one that left.

**Q44.406 The way back, by figures.** The tick reads the totals of days that changed since it last looked (each group at
most every 5 minutes), calls `shouldReturn` with all counts and figures, and goes the same way. This is the second line: it also sends back what `automation_problem` should have (its call failed, or more
than 200 failing units of the old version).

**Q44.407 After it.** The test of part 43 is stopped (again by the next tick if that fails). Units on the returned version get the
other version with their next run. What waits in a queue asks `stillInForce` before it leaves (state not readable: the job is tried again; 5 minutes after the first try it is sent). `calm_until`: 24 hours; the
second return in 7 days: 14 days.

**Q44.413 The version in use changes under a trial.** New code, `putBack` or a return during stages 1 to 3: the trial ends as `restarted`, its test is stopped, the candidate is `ready` again and begins anew with new means.

**Q44.408 Going on.** `nextStep` once per tick and trial, compare-and-set. It asks for an early figure of this stage; without one the trial stays. The tick puts `automations.results` in the queue every hour for tenants with counted units that are due (`due_at`). `replace`: `in_use`, `previous`, stage 4 with the share 90 in
one transaction, through the function registered with part 43, so that its record and its undo are complete.

**Q44.409 Grading while it runs.** Tenant job `automations.grade`: in stage 1 at most 50 pairs a day over all
tenants, later 10. **A pair is one unit of each arm that began in the same tenant, on the same day and in the same stage**, so one job of one tenant sees both; at most 5 pairs per tenant and day, the units chosen by the smallest hash of trial and unit, not by the job's order; for the mean before a trial, which a `ready` version asks for, the same job grades 60 finished units, whichever version ran them; only whole pairs are written, with the share 0.5; a unit that cannot be graded any more is replaced by another of that day; graded inside the tenant with its own route, by the judge of TSI2, without telling it the version. Only the
grade is kept. It is one of the at most four figures and for most automations the early one. Paid through `paidCall`; at the ceiling no grades come and the trial stays at its share.

**Q44.410 Telling staff.** Rules `automation_base_for_tenant`, `automation_replaced`, `automation_returned`, `automation_waits` (warnings; open for 7 days after
the event), `automation_watch_silent`, `automation_fails_elsewhere` and `automation_base_failing` (critical). Each names the automation, the two
numbers and the cause. Nothing waits for an answer.

**Q44.411 Staff.** `trials`, `trial`, `apply`, `stopTrial`, `release` of design 7.3. `release` needs a reason and is for automations that name one in `needsRelease`. `apply` takes a version that `waits_for_staff` or is `ready`, with a reason; stage 4 follows as always. `stopTrial` also ends a version that waits. A staff version
may be put in use without a trial only after the gate, with a reason, and stage 4 follows. For an automation that is not released, stage 4 draws nothing and compares nothing (`compares: false`): touches and bursts only, and it ends after 14 days.

**Q44.412 The first automation, end to end.** `knowledge.extract`: a better version wins and is in use for all; a worse one goes back;
in a test with a clock that is moved on.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 3 the eight rules of design 5.7 with database, two workers, two ticks at once, killed processes | 0 broken, 0 counted twice or lost in 1,000 histories, both versions slipping on 2 % of units, traffic with working hours and a peak, customers who say stop and persons who take over during runs; equal versions sent back in ≤ 15 % of them by all causes together, a version in use sent back by a burst in ≤ 1 %, no touch from a stop or a take-over; two tenants with odd websites on one day, among 20 and 200 tenants, send nothing back; after a burst the failures of the version that left are not charged to the one put in use; each of 8 planted faults found | `node tools/kpi/automations-server.mjs --only KSI3 --gate` |
| KSI 4 the time to go back | touch, failures, burst ≤ 1 s, for all of 5,000 tenants; figure ≤ 5 min after the totals and ≤ 90 min after the unit is finished; 0 acts begun later than 20 s after by processes that can read the state, 5 min by others | `… --only KSI4 --gate` |
| KSI 5 a tick with 5,000 tenants, 10 trials, 60 days | ≤ 2 s; picking p95 ≤ 10 ms | `… --only KSI5 --gate` |
| KSI 6 normal pages while trials run and 500 failures a minute are reported (4 platform connections per process) | p95 ≤ 1.05 ×; 0 queries added | `… --only KSI6 --gate` |
| KSI 11 switches with trials open | 0 of 1,000 | `… --only KSI11 --gate` |
| KSI 1, KSI 2, K1, K2 | as before | their commands |

Run long measurements in parts beside each other; none needs more than about ten minutes.

**For the Fable review of TSI3S04, S06 and S07:** the rule "not alone" of Q44.414 (3 tenants, or 5 % of the active ones, within 24 hours; D60) was written after the last look of the design's reviewer and was not simulated. Judge it here, with the case of odd websites in KSI 3. The same holds for the 15 % in KSI 3 (D64).

## Out of scope

Any new rule for going back or on (change TSI0 and its proof first); naming a winner (TAB2); other automations.

## Decided by default

The counting rules exist twice, in SQL (at once) and in the package (proof), because a return has to happen in the transaction that
counts. The SQL compares whole numbers only, and a test compares both over the whole table: for every share and 0 to 200 old failing units the least number and the one below it.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI3S01 | What TAB1 to TAB3 give | docs | Names for P1 to P9; gaps to the chain session | Sonnet medium | none | all |
| TSI3S02 | Situations first | test | 50 stories with their right end (who gets which version, what is counted, when it goes back), protected | Opus high | Opus high | Q44.402 to Q44.408 |
| TSI3S03 | Tables | build | 4420, `automation_split_least`, wrappers, lists; `pnpm kpi:k1 --gate` | Opus high | Opus high | Q44.401 |
| TSI3S04 | The problem function | build | `automation_problem`; 50 callers at once; SQL and package over the whole table | Opus high | **Review F** (one review for S04, S06, S07: the way back) | Q44.405 |
| TSI3S05 | Beginning a trial | build | `trials/begin.ts`, every reason not to begin, waiting versions that end, a trial that begins anew | Opus high | Opus high | Q44.402, Q44.413 |
| TSI3S06 | The draw | build | `automation_draw`, `withVersion` with arms, the cap with 50 callers at once | Opus high | **Review F** (as S04) | Q44.403 |
| TSI3S07 | Watching and going back | build | `trials/watch.ts`, `watched_until`, missing totals, `stillInForce`, calm times, one tenant alone, a version freed after 96 hours | Opus high | **Review F** (as S04) | Q44.404, Q44.406, Q44.407, Q44.414 |
| TSI3S08 | Going on and replacing | build | `trials/next.ts`, the function for part 43 | Opus high | Opus high | Q44.408 |
| TSI3S09 | Hourly results | build | The queue from the tick, `due_at`, 5,000 tenants | Opus high | Opus high | Q44.408 |
| TSI3S10 | Grading | build | `automations.grade` | Opus high | Opus high (what leaves a tenant) | Q44.409 |
| TSI3S11 | Alerts and staff procedures | build | Rules, texts, contract, matrix rows | Sonnet medium | Opus high | Q44.410, Q44.411 |
| TSI3S12 | The first automation, whole | integrate | The test of Q44.412; seams repaired | Opus high | Opus high | Q44.412 |
| TSI3S13 | KSI 3 and KSI 4 | test | Histories with kills, planted faults, slips, times | Opus high | Opus high (plants a fault of its own) | KPIs |
| TSI3S14 | KSI 5, 6, 11 | test | Size, pages with a storm of failures, switches | Opus high | Opus high | KPIs |
| TSI3S15 | Isolation | harden | K1, K2 inputs by an agent that did not see the work | Opus high | Opus high | K1, K2 |
| TSI3S16 | Review of the whole | review | Everything between a problem and the return; findings repaired at the cause; KSI 3 and KSI 4 again | Opus high | **Review F** of the whole track | all |
| TSI3S17 | Acceptance and documents | accept | As TSI1S13 and S14; the runbook page "An automation went back"; two lines for `docs/HUMAN_TODO.md` of design section 14 | Sonnet medium | none | all |
