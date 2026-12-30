# TADSS23 · The watchdog: pausing

- Mark: needs TADK and TADH. Exactly: `watchSpend`, `guardChanges` of `@erp/ads`; the feature key for job and schedule. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1175, Q41.1176, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1175 Q41.1176
  Q41.1180`

## Outcome

Accounts are looked at as often as their spending asks for, and paused before a limit is passed, also when no figures arrive.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/jobs/src/{run,schedules}.ts (what is skipped, `wakingSchedules`), account.ts and sleep.ts (their comments); docs/HOWTO.md, "Add a schedule"
- docs/design/part-41.md lines 265 to 286
- packages/ads/src/watch.ts (contract)
- packages/server/src/advertising/sync/{figures,structure}.ts, limits/guard-input.ts, changes/stop.ts, jobs.ts
- packages/jobs/src/registry.ts (`due`)

## Owns

- packages/server/src/advertising/limits/share.ts (the one line)
- packages/server/src/advertising/watch/{job,act}.ts, jobs.ts
- packages/server/test/advertising/watch/{job,act,under-stop}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job
- packages/jobs/src/{registry,schedules}.ts (`wakes`), packages/jobs/test/{schedules-due,sleep}.test.ts (cases); packages/server/src/advertising/core/state.ts (`advertisingLive`); docs/HOWTO.md, "Add a schedule" (one point)

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.watch` with a schedule every 60 s, `dueLimit: 1000` (a stop for all reaches 1,000 tenants a minute; an ordinary
  minute names only who is due), and `due: (limit, databaseId) => platformApi().ads_due_tenants('watch', limit, databaseId,
  adsNow())`; the schedules of `figures`, `structure` and `end_days` get theirs here too.
- Order of a run: `ads_due_begin` before anything is read, stops of platform and everything first (write this tenant's pauses), then
  figures, structure when older than 6 hours, input, `watchSpend`, act, `next_watch_at`, `ads_due_done` with `nextCheckMinutes` (not
  `ads_due_put`: put wakes, begin takes, done moves later). The input is built with the row lock on `ads_settings` held.
- A reading that fails: `watchSpend` runs with the old `figuresReadAt`, so `blind` comes by the clock.
- `total` pauses all accounts, `funds` all managed ones, in one transaction through `stopIn`. Nobody is paused because a month
  turns.
- **At LinkedIn "days times the daily budget" is no limit** and at TikTok the account's own figure counts: both come from the input;
  no shortcut here.
- `near`: event `advertising.limit.near { accountId }`, once a month and limit.
- **`budgetShareChanged` (TADSS12a) gets its second half here**: after its commit the judging part of a run for that tenant (input,
  `watchSpend`, act), in a transaction of its own, on the figures that are stored and with no request to a platform. The wake it
  already sends brings the full run. A failure of this part is logged and never undoes the split.
- **Under a stop, of the platform or of everything, the pauses come first**: no request of this tenant to that platform reads
  anything while a pause of it is not out, because both take from the same window of requests (`takeSlot`). When its pauses are out
  it reads **structure** once, then every 60 minutes while the stop stands; an active campaign of ours found then is paused again.
  Figures wait until the stop ends.
- `due` of all four schedules is the one call of `ads_due_tenants`, which gives up after 5 s and throws (TADSS05a), and nothing
  else: no second query, no loop. Thrown means: nobody this minute, the next minute asks again; no alarm for a single one.
- 1,000 runs a minute need the worker; the cron drain alone does not carry them: say so in the job's comment (RUNBOOK: TADSS33).
- **Registered with the feature `core`** (contract section 8): `runJob` skips a job whose feature is not in the plan. Its schedule
  has `due`, so only tenants with a row of `watch` are asked, never every workspace. Before figures or structure are read it asks
  for `advertising.core`; without it the run is: the stop of TADSS24b, pauses that are open and have no job, `figures` made due
  while a managed account has a day that is not booked, done. **Whatever it must do at every stage it does by a pause.**

**From the finished steps (23 December 2026, chain C):**

- **Two runs of the same tenant and kind never overlap** (review of TADSS05a): `woken` is one mark per tenant and kind, so an overlap can lose a wake-up. Key the job by tenant and kind, end the run well inside its own limits, and test that a second run beside a first does nothing.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **Second net for the caps** (contract section 12, 5): each run asks `capPause` (TADSS13b) for the tenant's managed accounts and writes the pauses that are due, by the same function as the job of the end days.
- `malformed` of the input (TADSS13): the kernel then pauses all accounts of the tenant, which is right; `account_malformed` tells staff
  which account and why, once a day, and the pause ends only when the account can be computed again.
- A tenant in `starting`: `settleBudget` and `settleState` before anything else (contract section 14), so that money that arrived without its event starts the advertising within one interval. `spendEffect` decides what the watchdog may still let out (section 13).
- **`port_owed`** (contract section 14) is told to the money's port in each run, in `off` and in every stage, in the name of the person who asked, until it answers; a tenant in `off` whose `summary().nextChargeOn` is not null is stopped there again. A row of `watch` stays while something is owed.
- `defineJob` names `account: 'records'` for `advertising.watch` (contract section 8; the check `job-account` refuses a job without it).

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- **A database that sleeps: contract section 8, "Schedules and a database that sleeps", is the rule, and this step builds it.** The four schedules (`watch`, `figures`, `structure`, `end_days`) run every 60 s with `due`, without `mayWait`, and with `wakes: advertisingLive`. The reason in one line: with `core` alone each of them would keep every dedicated database awake for ever,
  also of workspaces that never advertise, and that is paid for by the hour.
- `wakes?: (tenantId: string) => Promise<boolean>` of `defineSchedule`: a function, else it throws when it registers; with `mayWait` it throws, because the two contradict each other. `wakingSchedules` alone asks it, for a tenant for whom `wouldRun` is true; a throw is logged by its code and counts as yes. `runSchedules`, `due` and schedules without it are unchanged.
- `advertisingLive(tenantId)`: true unless `ads_settings.state` is `off` or there is no row. Whoever moves the state out of `off` does it in a commit of a request or of staff, and that touch wakes the database (`packages/db/src/touch.ts`).
- Keep the interval at 60 s: `due` is asked after the claim, so with the platform away one interval is lost.
- The jobs name `core`, `records` for this one (contract section 8): a schedule with `due` names active workspaces only; what a closed one still needs is TADSS24b's.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **Second net for a collection that ended by itself** (contract section 17, 5): in each run, in `on` with a managed part above 0, `budgetInForce(tx, new Date(now))` null pauses the managed accounts, by the function of 19d. Without a port nothing managed runs anyway.
- `port_owed` `lower` is told through the function of 12b, so the fee is compared first: another, higher fee, `account_not_open` and `feature_off` leave it owed without an alarm; the need of the tenant stands. `stop` is told whatever the fee, the key or the stage says. A managed part of 0 is told as `stop`.
- "A managed account has a day that is not booked" is asked with `lastDayToBook` (22c), closed accounts included.

## Done when

- the event `ended` never came: the next run pauses the managed accounts, once; a budget owed as `lower` with a raised fee is not told in ten runs, and is told once after the new terms; an owed `stop` is told in `restricted` and without the key
- a lowering cap 13 minutes old whose job never ran, and no run of `end_days`: the watch pauses the campaigns; both jobs at the same time: one pause; and: a port that is silent for ten runs, then answers: told once more, `port_owed` empty; and: a tenant in `starting` whose charge is paid and whose event never came: `on` after the next run; and: one malformed account: all are paused, one alarm that names it; and: `under-stop.test.ts`: 40 campaigns at the pace of the platform:
  40 pauses, and no read before the last; a person switches one on again: paused within the hour; no figures are read; the stop ends:
  they are
- **asleep and awake** (`sleep.test.ts`, `schedules-due.test.ts`): a dedicated database of a workspace that never advertised, and one in `off`, falls asleep with our four schedules registered and none of them wakes it; in `starting`, `on` and `stopping`, also without the key, it stays awake and each schedule is claimed every minute; a start wakes a sleeping one; `wakes` that throws keeps it
  awake; `wakes` with `mayWait` is refused; without `wakes` everything is as before. Planted fault: `wakes` left out of `wakingSchedules` turns a case red
- each verdict on the simulated platform with the truth compared after the pause
- a dead platform for 25 hours: `blind`; a dead job for 10 days: no month passes its limit
- interval 180, 60, 15; made due by a lower limit and a person's change
- a share of lead finding that rises over what is left: the accounts are paused in the same call, without a request to a platform;
  two watch jobs of one tenant at once; a raise recorded while the input is built
- over a simulated day a calm tenant is watched 8 times, not 144; a wake-up during a run is not lost, also when the send of its
  claim is dropped because the run still goes on
- 40 tenants due at once (its own database): 40 jobs, no walk over all tenants, a workspace without a row of `watch` gets none;
  `ads_due_tenants` that hangs: the pass goes on with the other schedules within 5 s, nobody is watched this minute, the next minute
  names them
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/job.test.ts
  packages/server/test/advertising/watch/act.test.ts packages/server/test/advertising/watch/under-stop.test.ts` passes, and so do
  the other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS23` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Going on after a safety pause (TADSS23b). Breaker (TADSS24a).

## Review

By an agent that did not see the work, on Fable at high effort. Hide spending from it; then let a stop wait behind a read. A reviewer
does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the watchdog (money path), the pauses of a stop before every read, also after a changed share of lead finding. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS23 | second look at the watchdog (money path), the pauses of a stop before every read, also after a changed share of lead finding (independent review done on Opus at high) | `git log --oneline --grep '^TADSS23'` |
```
