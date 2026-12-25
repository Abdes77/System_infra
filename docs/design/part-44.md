# Part 44: automations that improve themselves

Design of 22 December 2026. What the owner asked: `docs/REQUIREMENTS.md` section 18, with sections
17 (tests, modes, hard limits) and 22 (who does what). Home: chain E. Numbers: migrations 4400 to
4499, requirements `Q44.<n>`, measurements `KSI <n>`, tracks `TSI<n>`. A track session reads
`CLAUDE.md`, its own spec and the sections of this file its spec names. Where a spec and section 7
(contracts) disagree, section 7 wins. Where this file and `docs/REQUIREMENTS.md` disagree, the
requirements win.

## Summary in plain language

- **Every automation gets numbered versions.** A version is data: instruction texts, numbers inside
  a range, choices from a list, switches. It is never code. One version is in use; the ones before
  it are kept.
- **A version can only fill in the parts that are open.** What keeps people, money and data safe is
  in the code around it: tools, permissions, limits, checks, the spending guard. A version has no
  field for them, so it cannot change them.
- **A new version is tried in four steps**: checked against the limits, run on invented cases and on
  a tenant's own past cases inside that tenant, then given to 5 %, 15 % and 50 % of real cases. If it
  wins, it is used for everybody, and the old one keeps 10 % for 14 days so that the two can still be
  compared. A share grows only after the figures of the step before were counted and are not worse.
- **The old version comes back by itself.** One act that a sound version never tries, more failures than
  the old version has, or a figure shown to be worse is enough. Coming back is one changed row, so it takes the same moment for one tenant
  as for 5,000.
- **If the watching stops, the new version stops too.** It is only given out while the watcher has
  confirmed it in the last 15 minutes.
- **The improver** writes new versions. It never sees a tenant's record: it reads the version, invented
  cases and totals.
- **Arithmetic decides, not a model.** The AI writes and grades; whether a version moves on, wins or
  goes back is computed from counted results, and that arithmetic is proven on its own.
- Advertising is connected and tested on an invented market only. A real trial across customers waits for
  a written confirmation about Meta's data rule.
- Seven tracks, 89 steps. The first two need nothing of another part and can start today. No screen
  is built. Nothing changes for anybody until a feature key is switched on.

## 1. Need by need: what exists, and what is used

Checked on 22 December 2026 in this branch, on the remote branches of the build (their migrations, and a search
of their code for versions, trials, champion and challenger, improver, hold-out) and among open-source
code. **Nothing of this part exists yet.** Tenant workflows are versioned with the tenant's own
configuration, and roll-outs move templates; neither versions an automation of the platform.

### 1.1 From this repository

| Need | Met with | What is missing there |
| --- | --- | --- |
| A platform-owned document in versions | The pattern of `platform.template_versions` (`packages/server-admin/src/config/template-store.ts`) and of `platform.scripts.active_version_id` with `script_versions` and `killed_at`: published rows that do not change (drafts of templates do), and a pointer | `packages/config`'s own `publish` and `rollback` take a tenant database and `ConfigDoc`, so they cannot hold a platform document. Their idea is kept: compare-and-set on a revision, versions never edited |
| Stable JSON for a hash | `canonicalJson` (`@erp/workflow`, subpath `canonical`) | nothing |
| Moving in steps, pausing, one worker at a time | The pattern of `packages/server-admin/src/fleet/rollouts/` (lease, compare-and-set on the state, tick with a budget) and `claimSlot`, `takeLease`, `releaseLease` of `fleet/cursors.ts` | The roll-outs themselves are not used: their tables point to `template_versions`, they write into every tenant, their gate only pauses and compares with nothing, and going back is a person's call for at most 100 tenants at a time. Here one pointer serves all tenants, so there is nothing to roll out tenant by tenant |
| Platform-wide work every minute | A `FleetPart` (`packages/server-admin/src/fleet/tick.ts`); cron and worker call it already | One name added to the closed list `FleetPartName` |
| Telling staff | `defineAlertRule` (`fleet/alerts.ts`): warnings are e-mailed once | rules added |
| Counting failures over all tenants in a window | The pattern of design 41's `platform_api.ads_failure_note` | own function |
| Reading platform rows from a tenant's process | A definer function in `platform_api`, `platformApi()` of `@erp/db` | functions added |
| Switching off for one tenant | Feature keys; `platform_api.tenant_runtime`, at most 30 s old | there is no switch over all tenants for a key; this part has its own (section 5.6) |
| Model calls, cost | `askModel`, `runModelSteps`, `AI_TASKS`, `costOf`, `countDailyKey` (`packages/server/src/{adapters,ai}`) | no table for AI the platform pays itself; TSI2 adds one |
| Running and grading invented cases | `@erp/ai-evals`: `runConversation`, `runChecks`, `judge`, `gradeConversation`, `compareBaseline`, `DEFAULT_THRESHOLDS` | It runs only in tests today: a dependency rule for `packages/server-admin` and `packages/server`, and a way to go on after 20 seconds (TSI2) |
| Invented cases for replies | The scenarios of TEVL2 (`packages/server/test/inbox-eval/fixtures/`, not built yet) | TSI5 turns them into case data |
| Invented months for advertising | `guardChanges` and `itemAfter` of `@erp/ads` (TADK) | A model of a market: `createSimPlatform` is for tests only and knows spending, no leads or customers. TSI6 writes a small one |
| Who gets which version, exposure, the winner, modes, the staff list of limits, apply and undo with a record | Part 43 (TAB1 to TAB3). A trial **is** a test of part 43; no second test engine is built | Section 8 says what this part asks of it |
| Comparing two shares | `compareRates` (`@erp/ads-signals`) is what TAB2 builds on for naming a winner | It has one fixed look and no answer to "is it getting worse, asked every five minutes": section 5.4 |

### 1.2 Open source

| Need | Looked at (22 December 2026) | Decision |
| --- | --- | --- |
| Writing better versions | `@ax-llm/ax` (Apache-2.0, TypeScript, 25 MB, has GEPA), `gepa` and DSPy (MIT, Python), promptfoo (MIT, 73 dependencies) | **Not used.** One run is many model calls in one process and is not known to continue after a kill; our jobs last 20 seconds. The idea of GEPA (read the failures, propose, keep what is better on a set) is written as a small loop that saves after every call. No code is copied |
| Grading | `autoevals` (MIT, brings its own OpenAI client) | Not used: `@erp/ai-evals` does it |
| Growing shares, stopping | Flagger, Argo Rollouts (Apache-2.0, Kubernetes), GrowthBook (MIT except its enterprise folders; statistics in Python), Unleash (AGPL, excluded) | Ideas only: steps, gates, automatic stop |
| A test that may be looked at all the time | No maintained JavaScript package found. Method: Waudby-Smith and others, "Time-uniform central limit theory and asymptotic confidence sequences", arXiv 2103.06476 | About 40 lines from the published formula, section 5.4 |
| Showing a difference | `rfc6902` 6 (MIT, no dependencies) | Not needed: a version has at most 24 named parts, and the difference is the list of parts that differ, before and after |

New dependencies: none in the shipped code; `fast-check` (MIT) for tests, the line TADK adds.

## 2. What this delivers, and what stays out

| Id | Requirement | Track |
| --- | --- | --- |
| Q44.1 | Every automation exists as numbered versions; one is in use for all tenants, earlier ones are kept | TSI1 |
| Q44.2 | A version is data; it has no way to name a tool, permission, limit, check or money rule | TSI0, TSI1 |
| Q44.3 | A new version acts for a real customer only after its static check, invented cases and, where allowed, past cases | TSI2 |
| Q44.4 | One tenant's records are never used for another tenant or shown to the improver; only totals leave a tenant | TSI2, TSI4 |
| Q44.5 | Before each act, the act is checked against the hard limits of the code and of the staff | TSI0, TSI2 |
| Q44.6 | A new version gets a share of real cases that grows as its figures hold | TSI3 |
| Q44.7 | A winner becomes the version in use for every tenant with no person's yes, when the mode says so and staff have written the limits | TSI3 |
| Q44.8 | A touched limit, a burst of failures or a figure shown worse puts the previous version back at once, by itself | TSI0, TSI3 |
| Q44.9 | If the watcher stops, a version still on trial is no longer given out | TSI0, TSI3 |
| Q44.10 | An automation always has a version to run: the last resort is the one in the code | TSI0, TSI1 |
| Q44.11 | The improver writes versions and forks and enters them; it does this for every automation that is registered | TSI4 |
| Q44.12 | Staff can read all versions, events and figures, put any version back, write one, stop a trial, freeze; they are told after the fact | TSI1, TSI3 |
| Q44.13 | Every version, move, reason and who or what did it is recorded and can be undone | TSI1, TSI3 |
| Q44.14 | Replies and qualification of the inbox are connected | TSI5 |
| Q44.15 | Rules, planner and texts of advertising are connected; the money rules are outside | TSI6 |
| Q44.16 | Switched off for one tenant or for all without a deployment | TSI1 |
| Q44.17 | The normal pages of the app are not touched | all |

Stays out: screens (section 11); a version for one trade, language or tenant (decision D3); improving
the improver, the judge or the watcher (D8); the test engine, the modes and the staff list of limits
(part 43); tenants' own workflows and settings; the chat assistant (part 46 decides whether to register it).

## 3. The words

- **Automation**: something the platform does by itself, registered with a key (`inbox.reply`).
- **Parts**: the named fields of a version. **Open parts** can differ between versions. Everything else
  of the automation is **fixed**, in code.
- **Base**: the version written in the code. It is always there.
- **Version in use**, **previous version**, **candidate** (a new one on its way).
- **Fork**: a candidate that does not start from the version in use, or that rewrites every text part.
  It goes the same way and replaces the version in use when it wins.
- **Case unit**: what gets one version and keeps it: a conversation, a lead, a page, or for
  advertising a whole tenant.
- **Trial**: the test of a candidate against the version in use. It is a test of part 43.
- **Return**: the previous version is put back.
- **Touch**: an act that a limit refused.

## 4. How it works

```
 improver (TSI4) or staff or new code
        │ writes a version (data)
        ▼
 1 static check ─► 2 invented cases ─► 3 past cases, inside each tenant ─► ready        TSI2
                                                                             │
        ┌────────────────────────────────────────────────────────────────────┘
        ▼
 stage 1: 5 % ─► stage 2: 15 % ─► stage 3: 50 % ─► winner? ─► stage 4: in use, old keeps 10 %   TSI3
        │                                                            │ 14 days
        └──── touch, failures, worse figure, watcher silent ─────────┴──► previous version back

 one run of an automation:  pick a version ─► run ─► check each act ─► act ─► note the result    TSI1
```

**One run.** The automation calls `withVersion(...)`. It gets the version for this case unit (one read
of the platform database by primary key), builds its request from the open parts and its fixed
frame, and checks each act with `mayAct` before doing it. In its own transaction it writes the case unit's
row. Afterwards the tenant's totals of the day are set, not added, on the platform.

**A picked version is used for one run only.** A run lasts at most 20 seconds, so after a return nothing of
the old candidate acts later than that. An act that waits in a queue (a message to be sent) is
checked again just before it leaves.

**Two databases.** The platform and a tenant may be in different databases, so no transaction spans
both. The truth about cases is in the tenant; the platform's totals are computed from it again and
again and can be lost without harm.

## 5. The guards

This section is what the Fable review of `autobuild/COORDINATION.md` section 13, point 3, judges.
The deciding functions are pure and live in one package, `packages/automations` (TSI0).

### 5.1 What a version can never change

Not "is not allowed to" but "has no field for". `checkContent` refuses an unknown part, and the runner
reads only the parts the automation declared.

| Never in a version | Where it is instead |
| --- | --- |
| Tenant isolation, permissions, which records are read or written | The record store, `getTenantDb`, the role the automation runs as |
| Its tools, and what a tool does | Code of the automation |
| The hard limits, their values, the modes | Limits of the code; the staff list of part 43 |
| The checks on what goes out (`guardReply`, `verifyFacts`, `checkAdText`, `checkPlan`) | Code |
| The model, its effort, its token and time limits | `AI_TASK_SETTINGS`, or the constants of an automation that has no task there (`knowledge/model.ts`, `inbox/ai/model.ts`) |
| Its cases, its figures, its stages, the rules in this section | Code, and `platform.automation_cases` |
| **The money rules of advertising**: `guardChanges`, `worstCase`, `watchSpend`, the budget, the account limits, the ceiling, the exposure, the money received, end days, stop switch, breaker, watchdog (TADK, TADS, TADY) **and** the slow start, "one raise per item in 48 hours", "by at most 20 %" (planned in TADP, not in the kernel's guard) | `packages/ads`, `packages/server/src/advertising`, as constants or staff settings. TSI6 proves it, section 9.2 |
| What a tenant set for itself (prices, hours, "do not send") | The tenant's settings. They always win over the version |

A **text part** stands at a fixed place in a request that code builds. Nothing is added around it: with the
base, the request is byte for byte today's. No sentence in the prompt says "these rules win", because
nothing rests on the model obeying one. The safety rests on `mayAct`, on the fixed output checks, and on tools
that check their own acts; none of them reads the text. The static check refuses a text that is too long, holds a
link, an e-mail address, a telephone number, an amount of money, a tool name that is not the automation's, a
placeholder that is not declared, or the marks that frame data in the prompt. That check stops mistakes, no more.

### 5.2 Hard limits, and the check before an act

A limit is data: an act, a fact about it, a comparison and a value.

| Kind | Meaning | Example | A refused act means |
| --- | --- | --- | --- |
| `never` | A sound version never tries it. **The fact is computed by code from the version and from what the run read at its start: not from what the model wrote, and not from anything that can change while the run is under way** | a raise above the most that is allowed, against the budget the run read; a record that is not the one of this run | a **touch**: the version is at fault |
| `output` | A check on what the model wrote | a price that is not in the tenant's list; a fact that is not on the page; a discount | a **failure**: every prompt, the base included, slips now and then. New and old are compared |
| `most` | Ordinary work can reach it | messages to one person in a day | counted; new and old are compared like failures |

- Why `output` is a kind of its own: `guardReply` and `verifyFacts` refuse some answers of any version. If one
  slip sent a version back, none would ever win, and every improved version would fall back to the base.
- **`never` limits have fixed values.** A value of the staff can change from one day to the next, and then a sound version would touch it. So staff's limits are of kind `most` or `output`.
- **What can change under way is no limit.** A customer writes "stop" while a reply is being made; a person takes the conversation over; a lead is won meanwhile. That happens to every version,
  and anybody can cause it. The automation's own code checks it first, as it does today (`reply/job.ts`, `withhold` in `send/job.ts`), and ends the run quietly: no touch, no failure, nothing is sent.
- **Quiet endings are counted all the same.** Stop words and take-overs are the clearest sign of a version that annoys people. Each unit counts once per reason (`quietEnds` of the automation: `stop`, `taken_over`; a lead won meanwhile is none), and new and old are compared by the split of section 5.4, like `most`.
  Who provokes one cannot choose the version, so this cannot be turned against one. They do not count for a burst.
- **Every act of every version is checked, the base included, and a refused act never happens**, whatever its
  kind. The automation does its safe thing (hands over to a person, does nothing).
- **Every tool with an effect is an act**: sending, booking, cancelling, handing over, closing. It is checked where the
  tool is carried out, not in the prompt.
- Limits of the code have a fixed value. Limits of the staff take their value from the list of part 43, read
  through part 43's own function (at most 30 s old). That list has a revision. A candidate checked against an older
  revision is not given out until the tick has checked it again; that takes at most two minutes.
- A fact that is missing refuses the act and counts as a failure.
- **While the staff's list for an automation is not complete** (section 17: "small tests"), a candidate stays in stage 1 or
  2 with its cap, and nothing replaces anything by itself. Staff see the figures.
- **No trial begins while a version in use touched a `never` limit in the 28 days before, counted from the newest version from code**: then the
  automation has a fault that comparing would hide. Staff get a warning. A sound version never touches one, so this is rare, and a corrected deployment ends it.

### 5.3 The check before a version acts at all

A candidate has to pass all of these, in order. Each result is a row in `automation_events`.

1. **Static**: `checkContent` and the current limits. A content that was refused here before is refused at once.
2. **Invented cases**: every case marked `must` passes in three runs out of three. On the cases the improver never
   sees, the mean grade is at most 0.25 below that of the version in use (`DEFAULT_THRESHOLDS.maxOverallDrop`) and no
   criterion more than 0.4 (`maxCriterionDrop`), both on the scale of 1 to 5. Better is not asked here: two equal versions
   differ by chance, and the trial decides. The requests are at most 1.25 times as long (input tokens) as those
   of the version in use.
3. **Past cases** (only in tenants with `automations.replay`): up to 200 past case units, at most 10
   from one tenant, tenant number one first. The candidate runs on them **inside the tenant, writing
   nothing and sending nothing**. No touch, not more failures than the version that ran then, no lower
   grade, each beyond chance. With no such tenant this step is skipped and the skip is recorded.
4. **Ready.** It waits for its turn: one trial per automation at a time.

### 5.4 When the previous version comes back

`shouldReturn` gets counted results and answers. **Failures and touches are counted by different case units**, not by
runs: a job that tries one bad page three times is one failure.

| Cause | On trial, and in stage 4 | Later | How fast |
| --- | --- | --- | --- |
| A `never` limit was touched | 1 touch | 3 units in 24 hours, from at least 2 tenants | In the call that reports the touch |
| More failures than the old version (answer not readable, refused by an `output` limit, wrong use of a tool) | At least 3 units, and a split between new and old that would happen by chance at most once in 1,000 if both were equal. Counted units of the present stage only, with that stage's share. The same for `most` and for each reason of a quiet ending | nothing to compare with | In the call that reports the failure |
| A burst of failures | In stage 4 too: within 10 minutes the version in use fails on at least 10 units, and on at least 3 times as many as in the worst 10 minutes of the 7 days before | the same | In the call that reports the failure |
| A figure is worse than the old version's | The lower bound of the harm is above zero | The figure is compared with its own last 28 days and staff get a warning | At most 5 minutes after the totals that show it. How old the totals are: section 5.5 |
| The watcher is silent | 15 minutes on trial, 60 minutes in stage 4 | does not apply | By itself: `choose` looks at the time |

- **The worst 10 minutes.** Failures are common, because a refused answer is one, and they follow the working day. So the measure is not a mean but the highest number of different failing units in any 10 minutes of the last 7
  days, for this automation, all versions together, without days on which there was a burst, whatever came of it (the 7 latest other days of the last 15). Once a day the tick stores `burst_least = max(10, 3 · highest)`, a whole number, **at most half as much again as the day before**, so that days just under the threshold cannot drive it up; it falls without a limit. An automation that has run for less than 7 calendar days has none, and the burst does
  not count yet.
- **One tenant is not everybody.** In every 10 minutes the tenant with the most failing units is left out of the count, in the burst and in `highest` alike. So one odd website, or one person who provokes the bot, does not send a version back for everybody and does not spoil the
  measure (with only 2 to 4 tenants it still can). When only one tenant used the automation in the last 7 days, it is counted (`burst_all`).
- **A breakdown in one tenant alone** is not the version's return but that tenant's protection. The tick looks every minute: a tenant with at least 10 failing units **of the version in use** in 10 minutes, and 3 times its own worst 10 minutes of the last 7 days, gets the switch `base` by itself (section 5.6), and staff a warning. This also
  covers tenants that take part in no trial, which neither the split nor the figures see. The switch ends by itself when another version comes into use, or after 14 days. When the base is in use anyway, or was itself returned, refused or set aside, only the warning is sent; when only one tenant uses the automation, the burst decides.
  **When it is not one tenant alone**: as soon as 3 tenants, or 5 % of those that used the automation in these 24 hours if that is more (2, while fewer than 10 use it), got this switch for the same version within 24 hours, the version goes back like by a burst. So a breakdown everywhere cannot hide behind one switch after the other.
- **A new normal is learned.** When at least 4 of the last 7 calendar days had a burst (weekends are quiet, so 7 never come together), no day is left out; the tick asks this afresh each day: failures have become more for a reason that lasts, and the threshold follows. Simulated (200 histories, failures 3, 5 or 10 times as many for good): from the second week after the change on a burst in 0 to 1 % of the weeks, with the limit of half a day's rise too.

  Simulated with all tenants counted, over 14 days, 300 times each, for a mean of 0.1 to 50 failing units per 10 minutes, all in office hours or with one hour of four times the mean, quiet weekends, days that differ:

  | Rule | Sent back by chance in 14 days | The same, traffic grown by half at once |
  | --- | --- | --- |
  | 5 times the mean (rejected) | up to 100 % | |
  | 1.5 times the highest | up to 18 % | up to 95 % |
  | 2 times the highest | up to 1.3 % | up to 44 % |
  | **3 times the highest** | **0 of 300 in every case** | **up to 1.3 %** |

  A version that suddenly fails 25 times as often as usual (2 % to 50 %) is noticed after 3 to 10 minutes (median) from a mean of 0.5 on, when it begins in busy hours. With the largest tenant left out (2, 5, 20 and 200 tenants of very different size, a mean of 1, 4 and 20, 120 times each): 0 sent back by chance in every case; 3 to 12 minutes (median) for a breakdown in office-hour traffic. Where one hour has four times the mean, that hour sets the threshold and a breakdown outside it takes longer: 8 to 41 minutes (median) in the reviewer's run, caught the same day in 98 to 100 %; one tenant with 60 failing units in 10 minutes
  sent the version back in 0 to 1 % of the days from 5 tenants on, and in up to 14 % with 2. One that fails 5 or 10 times as often may not be: the burst is for a breakdown. Slower harm is what
  the split and the figures of stages 1 to 4 are for. **After stage 4, a breakdown of an automation with fewer than 10 failing units in 10 minutes sends nothing back**; the comparison with its own last 28 days warns staff.
- **Two bursts in a row are not the version's fault.** When the version that a burst put in use bursts too within 96 hours, it stays: the cause lies elsewhere. Staff get a critical alert. (96, because failures follow office hours: from Friday evening to Monday morning are more than 60.) Each further burst of that version starts the 96 hours again, so one outside cause sends back one version at most, however long it lasts. A version that comes into use later (new code) is judged as usual. **The version the first burst sent back was then not at fault**: 96 hours after the last burst it is `ready` again and has to win a new trial (a version from code comes back as section 5.8 says). Until then no trial of the automation begins.
- **The split in whole numbers.** The package makes a table: for a share and a number of failing units of the old
  version, the least number of the new one that sends it back. SQL compares whole numbers with that table and
  computes no probability. A test compares SQL and package over the whole table.

  | Share of the new version | 0 old failures | 1 | 5 | 20 |
  | --- | --- | --- | --- | --- |
  | 5 % | 3 | 3 | 4 | 7 |
  | 15 % | 4 | 5 | 7 | 13 |
  | 50 % | 10 | 13 | 22 | 46 |
  | 90 % | 66 | 88 | 154 | 352 |

  At 90 % it is slow; that is why the burst counts from the first day of stage 4.

  Each count that is compared errs by itself: over all four stages 1 % of equal versions went back at an event rate of 1 to 2 %, 3 % at 5 to 10 % (2,000 runs each); a version with twice the events was sent back in 97 %, with three times in 100 %. With failures, `most` and two quiet reasons beside
  four figures, about one equal version in ten goes back wrongly. That is accepted: an equal version would not win either, and going back harms nobody.
- **Two lines.** The call that reports a problem decides at once, in SQL. The tick asks `shouldReturn` over all totals every
  few minutes and sends back what the first line missed.
- **Failures of others do not count**: the model provider down (`ModelUnavailableError`), our database, the
  tenant's settings. They hit both versions, and going back would not help.
- **An automation that returned twice in 7 days starts no trial for 14 days**, so it cannot be made to swing.

**"Worse", exactly.** For each counted case unit that is finished, with `p` = the share the new version had when
the unit was drawn, `m` = the old version's mean before the trial, `w = 4p(1−p)`:

    h =  w · (m − y) / p        for a unit of the new version
    h =  w · (y − m) / (1 − p)  for a unit of the old version

`y` is the result: 0 or 1, a part of 1, a grade, or a ratio. A **ratio** is an amount divided by the same tenant's own mean of
the 28 days before the trial, cut off at 10 inside the tenant; it has no currency. A tenant with a mean of zero is left
out of that figure. The mean of `h` is the harm. With `t` finished units, mean `H` and standard deviation `s`:

    r = sqrt((−2·ln(2a) + ln(1 − 2·ln(2a))) / 500)
    L = H − s · sqrt( 2(t·r² + 1) / (t²·r²) · ln(1 + sqrt(t·r² + 1) / (2a)) )

The version goes back when `L > 0`. This bound may be looked at as often as one likes. It needs only
the number, the sum and the sum of squares per stage and version. (A day on which a tenant had one unit sends that
unit's number; never a text.) Conditions: `a = 0.05 / 4`, at most four figures; at least 50 finished units in each
version; and **at least 30 of the rarer outcome expected in each** (`n · min(m, 1 − m) ≥ 30`; for ratios, 30 that are not
zero; not for grades). A unit is finished a fixed time after it began, not when its result comes in; else quick
results would count more.

**Grades are taken in pairs.** Not every unit is graded, so the draw's share does not describe the graded ones. The job grades one unit of
each version that began in the same tenant, on the same day and in the same stage, chosen by a hash of the unit, and only whole pairs count, with `p = 0.5`. With the draw's share instead, a day graded 0.3 lower than the mean sent
back 85 % of equal versions; in pairs 0.5 % at most (3,000 runs, spread 0.7, days that differ), and a version 0.3 worse was found in all runs after about 122 pairs (median).

**The mean `m` exists before the trial.** It is taken from the automation's units of the 28 days before (or the figure's own time, if longer), **whichever version in use ran them**: the bound does not need it exact, see the rows "2 points higher" and "lower" below. So a text that developers still change does not keep
an automation from being tried. The early figure and the one that names the winner need at least 30 finished units; for a grade, 60 units are graded first. Until then the
trial does not begin (`no_mean_yet`), and nothing is drawn. Another figure without that many is left out of this trial. So no unit is ever drawn and then left out on one side.

**Only units that were really drawn count.** One question decides for both versions: *is the draw open?* It is when the
trial is in stage 1 to 3, the tenant takes part, nothing is frozen, the cap is not reached, the watcher is alive,
the candidate is in state `trial` and was checked against the current limits, and the process runs the same text for the version in use as everybody (section 5.8). (In stage 4: the tenant takes part and
the watcher is alive.) While it is not open, every unit gets the old version **and none is counted, on either side**.
Counting only the old side would measure the day, not the version: with equal versions, a cap, busy traffic and a mean
two points higher than before, 95 % were sent back in the simulation, against at most 0.94 % with this rule.

Simulated for this design (one figure; caps as in section 5.5, then 3,000 units at 50 % and 5,000 at 90 %; 10,000 pairs
of equal versions, 1,000 pairs of unequal ones). "Four" is the chance that one of four independent figures errs:

| Old | New | Mean of the day against `m` | Sent back | Four | Units on the new version by then (median) |
| --- | --- | --- | --- | --- | --- |
| 2 % | 2 % | same | 0.2 % | 0.8 % | |
| 5 % | 5 % | same | 0.6 % | 2.4 % | |
| 10 % | 10 % | same | 0.9 % | 3.6 % | |
| 20 % | 20 % | same | 0.9 % | 3.5 % | |
| 20 % | 20 % | 2 points higher | 0.9 % | 3.7 % | |
| 20 % | 20 % | 2 points lower | 0.9 % | 3.6 % | |
| 50 % | 50 % | same | 0.6 % | 2.5 % | |
| 80 % | 80 % | same | 0.2 % | 0.9 % | |
| 5 % | 2.5 % | same | 98 % | | 611 |
| 20 % | 10 % | same | 100 % | | 152 |
| 20 % | 10 % | 2 points lower | 100 % | | 151 |
| 20 % | 15 % | same | 98 % | | 597 |
| 80 % | 70 % | same | 100 % | | 251 |

The constant that keeps four figures under 5 % is the 30. With 15 it was 6 to 7 % at rates of 10 to 20 %; with 25, up to
4.9 %. `a` stays: making it smaller finds less.

A unit keeps its side for the figures even when it later runs the other version (a silent watcher, a freeze). A failure or touch is counted, in the unit's row as in the split, only when the unit ran the version of its side.

**When the case unit is a tenant** (advertising), a result keeps changing while the version runs, and this bound
does not hold. There the comparison is made three times only, at the end of stages 2, 3 and 4: each
tenant's change `(after − before) / before`, new against old, one-sided
Welch test at 0.01, at least 15 tenants in each. `before` is, per figure, a time as long as the figure's `after` that ends where the trial began, when none ran the new version; `after` is the last such time of the stage. A tenant whose `before` is zero for the early figure or the winner's does not take
part from the start. A worse comparison sends the version back like any worse figure.
**A tenant that leaves, stops the automation or switches trials off during the trial is a result, on either side**: it counts with the worst change, −1 where more is better and +1 where less is better, for the version it had, at the end of the stage in which it left. In later stages it is not there any more, on neither side. Dropping it would hide the harm that drove it away. Touches and failures work as above.

> **Note of 24 December 2026 (chain E, `docs/DECISIONS.md`).** The row "3 units in 24 hours, from at least 2 tenants" stays as written. TSI0 measured its cost: with 10 to about 80 active tenants a good version is sent back too often unless one tenant's own switch fires less than about once a year, and "3 to 12 minutes" for a breakdown does not hold for few tenants (30.5 minutes with 2). The rule is kept because going back is the safe direction; TSI3 records each send-back with its cause and the tenants counted and measures the rate of one tenant's own switch. KSI 2 stays missed in 105 of 484 cells.

### 5.5 Stages: the share grows when the figures hold

Each automation names at least one **early figure**: finished within 72 hours (for tenants as units, 30 days). For most it is
the grade the judge gives inside the tenant (TSI3).

| Stage | Share of new case units | Most units on the new version | Stays at least | Goes on when |
| --- | --- | --- | --- | --- |
| 1 | 5 % | 1.2 times what the early figure needs: for a share `ceil(1.2 · 30 / min(m, 1 − m))`, between 60 and 360. For a grade: until 60 pairs are there to be graded, at most 360 units | 24 hours, and the early figure's time | the early figure has enough units **of this stage** on both sides and no figure is worse |
| 2 | 15 % | 500 | 3 days, and the early figure's time | the same, for this stage. The staff's limits are complete |
| 3 | 50 % | no limit | 7 days, and the time of the figure that names the winner | part 43 names it the winner, and no figure is worse |
| 4, in use | 90 % | no limit | 14 days, and the early figure's time | nothing sent it back: the trial ends and the old version is kept. No figure is asked for here |

- When the most is reached the draw closes; the stage then waits for the units it has. **No figures, no growth**: a trial whose
  early figure does not come in stays where it is.
- The 1.2 (and 60 pairs for 50) is slack for units whose result never comes. A pair needs a partner in the same tenant: where many small tenants have few units each, about one unit in four has one, so 360 units give about 90
  pairs (estimated, not measured). The tenants' totals say how many pairs there are; the tick closes the draw, for both arms at the same moment.
- **A stage that can no longer get its figure ends the trial at once**: the draw is closed, all its units are finished, **no unit or pair waits to be graded**, the month's amount is not the reason, and the early figure still has too few (`too_few_figures`, state `undecided`).
- An early figure whose rarer outcome is below 10 % would need more than 360 units: such a trial does not begin (`early_figure_too_rare`).
- A unit keeps the version it was given, until a return or a freeze.
- No winner in stages 1 to 3 after 90 days (tenants as units: 150), or "no difference": the version in use stays, the trial ends as `undecided`
  or `no_better`.
- In the mode *show staff first*, stage 3 ends as `waits_for_staff`.
- A tenant without `automations.trials` gets the version in use only, and still gets the winner.
- **A version that cannot be tried does not wait for ever.** Days are counted only while the first `ready` version of an automation is held back by a named obstacle (`too_few`, `early_figure_too_rare`, `no_mean_yet`, `never_touched`, `not_released`); waiting behind
  another trial is none. After 30 such days it becomes `waits_for_staff`; it is `ready` again when the obstacle is gone. Staff may put it in use with a reason, or end it. Whatever `waits_for_staff`, a winner too, ends by itself after 90 days as `undecided`, and the improver goes on.
- **The version in use changes during stages 1 to 3** (it went back, staff put another one back, or new code): the trial ends and the candidate is `ready` again.
- A stage 4 in which nothing is compared (put in use by staff without a trial) ends after its 14 days.

**Tenants as units.** A tenant is there once, so a share can only grow by moving tenants from the old to the new version. At the beginning all tenants that take part and whose
`before` is not zero are put in one random order, tenant number one first (`tenantOrder`, stored; the number is fixed from then on). At least 134 of them (15 % of them are 20), else no trial (`too_few`). The new version goes to the first ones; a tenant moves once, from old to new,
and back only by a return. Section 17's default, "a company keeps the version it first saw", holds for the new version; moving from the old one is what "a share that grows" means here. It is an exception to that default, so the owner is told (C44.6).

| Stage | On the new version | Ends |
| --- | --- | --- |
| 1 | the first 5 | after at least 7 days. 5 tenants cannot be compared: only touches and failures are looked at |
| 2 | 15 % | after the early figure's time, only with a comparison with 15 or more on each side that is not worse |
| 3 | 50 % | after the time of the figure that names the winner, with a comparison, and part 43's verdict |
| 4 | all but the last 10 %, at least 20 | after the early figure's time with one last comparison; without enough tenants after 60 days |

New tenants that come during a trial get the version in use and are not counted. Tenant number one is placed, not drawn, so it is left out of the comparisons.

**How old a figure is.** Runs send their totals at once. Results that come later are read by the job
`automations.results`: every hour for tenants with units of an open trial that are due, once a day for the others.
The hourly pass takes up to 25 minutes for 5,000 tenants. So a worse figure is seen at most about 90 minutes after its units are finished, and a conversion counted after 30 days is
seen after 30 days. Until then the early figures, touches and failures protect.

### 5.6 Switches

| Switch | For | Effect | From when |
| --- | --- | --- | --- |
| Feature key `automations.trials` (off) | one tenant | only the version in use, no trial | 30 s |
| Feature key `automations.replay` (off) | one tenant | its past cases are not used | 30 s |
| `freeze` | all, one automation, one tenant | no candidate is given out, nothing new starts. Returns still work | the next run |
| `base` | all, one automation, one tenant (for one tenant also by itself, section 5.4) | the version of the code runs, and no unit row, total or draw is written. Limits are still checked. A tenant that is a unit of a trial counts as one that left | the next run |
| `release` (off) | an automation that needs one (the three of advertising) | without it no real trial begins | the next tick |
| Improver off, monthly amount | the improver; all AI this part pays for | section 5.9 | the next call |

No switch needs a deployment. `base` for all is the emergency exit: the app then does what it did before this part.

**This part being broken is not a reason for an automation to stop.** When `automation_state` does not answer within one
second or fails, the run uses the version in use of the last state its process read, if that is at most 5 minutes old (kept per automation and tenant); when that state had the switch `base`, the base; never a candidate, and nothing is drawn or counted. Without such a memory it uses the base of its own process. Both are said in the log. So a returned text runs
at most 5 minutes longer in a process that is cut off, and a returned base only in a process that never read a state. The limits are not
part of that: they come from part 43's function, and without any known list the act is refused.

### 5.7 What always holds

Proven by generated histories (KSI 1 pure, KSI 3 with the database and killed processes):

1. A version that was refused, returned or not completely checked is never picked by a process that can read the state. (One that cannot: section 5.6.)
2. No act passes a limit.
3. `choose` always answers with a version that can be read.
4. After a return no run that can read the state picks the returned version, for any tenant.
5. No candidate is picked while frozen, or when the watcher is silent.
6. Two processes that move the same automation: one wins, the other changes nothing.
7. A returned version comes into use again only by a person's decision, with a reason, or, when a second burst showed that the cause lay elsewhere, by winning a new trial (from code: section 5.8). A touch, the split and a figure are never undone that way.
8. A unit of either version is counted only when the draw was open at the moment it was drawn.

### 5.8 New code

A deployment can change the base. The tick then registers it as a new version with origin `code`.
If the version in use also came from code, every process with the new build runs its own base at once, as today, and the pointer follows after 5 minutes in which every tick saw the same base; the one before is
kept. (Versions from code are tested before they are deployed, as today; they do not wait for the gate.) If the version in use was improved, the new base has to win like any other. When a developer changes
the parts themselves, `format` goes up; an older version is carried over by `upgrade`, and if that
is not possible the base is in use.

**Code and its text stay together.** While the version in use came from code and its hash is not that of the process's own
base, the process uses its own base; during a trial this holds for the old version too, and such a unit is not drawn. So a deployment that is rolled back, or a tenant app that is
deployed before the admin app, runs the text it was built with. Exception: a base that was returned, that the gate refused, or that staff replaced by putting another version back; its hash is in the
state (`returnedBases`), and then the version in use is taken, and the draw is open as usual.

**A deployment that is rolled back moves the pointer too.** When the version in use came from code and the admin app's own base is an older stored version (not in `returnedBases`), the tick puts that one in use, after it has seen the same base in every tick for 5 minutes (while a deployment runs, two
builds are alive). Then the units are counted again and trials can begin.

### 5.9 One amount for all AI this part pays for

Everything the platform pays here (writing, invented cases, past cases, grading) goes through one ceiling per month. A call first
**reserves** the most it can cost (`automation_ai_begin`); the reservation is replaced by the real cost afterwards
(`automation_ai_end`). A killed call keeps its reservation. So the month never passes the amount, whoever calls and however many at once.

| Who | May reserve while the month is below | At its ceiling |
| --- | --- | --- |
| Improver | 50 % of the amount | begins no attempt; a running one waits for the next month |
| Invented and past cases | 80 % | the gate waits; past cases are skipped for the day |
| Grading of open trials | 100 % | no grades: the trial stays at its share (section 5.5); touches, failures and the other figures still send it back |

Estimated with the price list in `packages/server/src/ai/prices.ts` (Opus 5.5), 5,000 tokens in per turn, 4,000 of them from the
cache, 300 out: about 1 cent a turn and 3 cents a grade. TSI2 and TSI4 measure it.

| Purpose | About, in US dollars |
| --- | --- |
| One attempt of the improver at a conversation | 8 |
| One gate for conversations (40 cases of 6 turns, three times, with the invented customer) | 20; for single answers 3 to 5 |
| 200 past cases | 8 |
| Grading one open trial for a month (up to 100 grades a day in stage 1, 20 a day later) | 20 to 30 |

So 100 dollars a month carry about one new version of a conversation automation at a time, or several small ones.

## 6. Data

Block 4400 to 4499: TSI1 4400 to 4409, TSI2 4410 to 4419, TSI3 4420 to 4429, TSI4 4430 to 4439, TSI5
4440 to 4449, TSI6 4450 to 4459. On 22 December 2026 the highest number on any branch was 4106.

| Table | Track | Columns (short) | Rules |
| --- | --- | --- | --- |
| `platform.automations` | TSI1, 4400 | `key` pk, `in_use`, `previous`, `base`, `replaced_at`, `calm_until`, `burst_least`, `burst_all`, `burst_put_in_use`, `burst_returned`, `burst_last_at`, `obstacle`, `improver_rest_until`, `base_seen`, `base_seen_since`, `released_at`, `released_by`, `rev`, `updated_at` | One row per automation. Every move is one `update … where rev = …` |
| `platform.automation_versions` | TSI1, 4400 | pk `(key, number)`, `parent`, `origin` code, improver, staff, `fork`, `format`, `content jsonb`, `sha256`, `state`, `set_aside` (replaced by staff; cleared whenever the version comes into use again), `attempt`, `limits_rev`, `created_by`, `created_at` | Unique `(key, format, sha256)`: handing in a content again takes the row that is there, and one refused by grades or stuck is checked again. Only `state`, `set_aside`, `attempt` and `limits_rev` may be updated (column grants); content at most 64 KB |
| `platform.automation_events` | TSI1, 4400 | `id`, `key`, `number`, `event`, `code`, `detail jsonb`, `staff_id`, `at` | Insert only |
| `platform.automation_switches` | TSI1, 4400 | pk `(scope, key, tenant_id)`, `freeze`, `base`, `set_by`, `at`; `auto_base_for` (a version), `auto_base_until`: the tick's own switch, apart from the staff's | |
| `tenant.automation_units` | TSI1, 4402 | pk `(tenant_id, key, unit, number, trial_id)`, `arm`, `stage`, `share`, `began_at`, `runs`, `failures`, `touches`, `mosts`, `quiet text[]`, `tokens`, `figures jsonb` (per figure: value, finished at) | `tenant_fn.protect`. In a trial one row per drawn unit and arm (unique; only a tenant that moves has two, and its row `new` holds from then on): `number` is the version of its arm, `arm` says it was drawn and is what counting goes by. Outside a trial `trial_id` is the zero id and `arm` is null; a unit that ran before a trial therefore starts with a new row on either side. Written in the automation's own transaction. No text. Kept 180 days |
| `platform.automation_totals` | TSI1, 4401 | pk `(key, number, trial_id, stage, tenant_id, day)`, `seq`, `units`, `counted`, `runs`, `failures`, `touches`, `mosts`, `quiet jsonb` (units per reason), `due_at` (when the next figure is finished), `pairs` (units that can be graded in pairs, at most 5; only in the row of the new version), `figures jsonb` (per figure, counted units only: n, sum, sum of squares, not zero; and the same for all units) | Stage 0 is work outside a trial. **Set, not added**: computed from the tenant's rows of that day; a lower `seq` never overwrites a higher one. Kept 180 days |
| `platform.automation_cases` | TSI2, 4410 | `id`, `key`, `part` learn, held, `must`, `input jsonb`, `expect jsonb`, `origin`, `sha256`, `retired_at` | Invented only. `held` and `must` come from code or staff, never from a model. **Strings and numbers only, no patterns**: a check that needs a pattern is named and lives in code |
| `platform.automation_case_runs` | TSI2, 4410 | pk `(key, number, attempt, case_id, repeat)`, `progress jsonb`, `passed`, `grades jsonb`, `codes text[]`, `done_at` | |
| `platform.automation_ai_use` | TSI2, 4410 | `id`, `month`, `key`, `purpose`, `reserved_micro_usd`, `cost_micro_usd`, tokens, `at` | One row per call, section 5.9 |
| `platform.automation_ai_month` | TSI2, 4410 | pk `month`, `amount_micro_usd`, `used_micro_usd` | The row that is locked when a call reserves |
| `platform.automation_replay_counts` | TSI2, 4410 | pk `(key, number, tenant_id)`, `run`, `failed`, `touched`, `better`, `same`, `worse` | Set, not added. Kept 180 days |
| `tenant.automation_replays` | TSI2, 4411 | pk `(tenant_id, key, number, unit)`, `codes text[]`, `grade`, `old_grade`, `at` | No text. Kept 30 days |
| `platform.automation_trials` | TSI3, 4420 | `id`, `key`, `number`, `against`, `test_id`, `stage`, `stage_since`, `most`, `draw_closed_at` (emptied only when a new stage begins), `drawn_new`, `drawn_old`, `watched_until`, `means jsonb`, `state`, `result jsonb`, `started_at`, `ended_at` | Unique: one open trial per key |
| `platform.automation_trial_tenants` | TSI3, 4420 | pk `(trial_id, place)`, `tenant_id` | The order for tenants as units |
| `platform.automation_problems` | TSI3, 4420 | `key`, `number`, `trial_id`, `at`, `tenant_id`, `unit_hash`, `kind`, `code`, `stage`, `share_pct`, `counted` | Touches and failures of the last 15 days |
| `platform.automation_split_least` | TSI3, 4420 | pk `(share_pct, old_units)`, `new_units` | Written by the package, section 5.4; 0 to 200 old units |
| `platform.automation_attempts` | TSI4, 4430 | `id`, `key`, `state`, `parent`, `fork`, `idea`, `candidates jsonb`, `number`, `step`, `at` | The improver's work, saved after each call |

`platform.automation_totals`, `automation_replay_counts`, `automation_problems`, `automation_trial_tenants` and `automation_switches` name a tenant: they go into
`RESTORE_OUTSIDE` and into the tenant's deletion (`docs/HOWTO.md`, "Add a table that names a tenant
outside schema tenant").

## 7. Contracts

### 7.1 `@erp/automations` (`packages/automations`, TSI0): pure, no dependency

```ts
export type PartValue = string | number | boolean | readonly string[];
export type Content = Readonly<Record<string, PartValue>>;

export type PartDef = { key: string; purpose: string } & (
  | { kind: 'text'; maxChars: number; placeholders?: readonly string[] }
  | { kind: 'texts'; maxItems: number; maxChars: number }
  | { kind: 'number'; min: number; max: number; decimals: number }
  | { kind: 'choice'; of: readonly string[] }
  | { kind: 'switch' }
);

export interface LimitDef {
  /** 'price_not_listed' */
  code: string;
  kind: 'never' | 'output' | 'most';
  /** The act it is about: 'send_message'. */
  act: string;
  fact: string;
  op: 'is' | 'in' | 'below' | 'at_most';
  /** Demanded for 'never': how code computes the fact without what the model wrote, and why it cannot change during a run. */
  why?: string;
  /** Fixed in code, or taken from the staff's list by `code`. */
  value: { fixed: PartValue } | { staff: true };
}

export interface FigureDef {
  /** At most four per automation. */
  key: string;
  /** 'share': 0 to 1. 'ratio': against the tenant's own mean before, no currency. */
  type: 'share' | 'ratio' | 'grade';
  better: 'more' | 'less';
  /** Hours after the unit began at which it counts as finished. */
  after: number;
  /** Exactly one figure is the result that names a winner. */
  names?: 'winner';
  /** At least one: `after` at most 72, for tenants as units 720. */
  early?: true;
}

export interface AutomationDef {
  /** ^[a-z]+(\.[a-z_]+)+$ , at most 60 characters. */
  key: string;
  format: number;
  unit: 'case' | 'tenant';
  /** 1 to 24. */
  parts: readonly PartDef[];
  base: Content;
  upgrade?(content: Content, fromFormat: number): Content | null;
  acts: readonly string[];
  limits: readonly LimitDef[];
  /** Reasons for which a run ends quietly and that count against a version. At most two. */
  quietEnds?: readonly string[];
  figures: readonly FigureDef[];
  /** No real trial until staff release it, for the reason named: 'design 41, A21'. */
  needsRelease?: string;
  /** Names with an underscore a text part may mention: its tools, its categories (`service_area`). */
  toolNames?: readonly string[];
}

export function defineAutomation(def: AutomationDef): AutomationDef;            // throws on a bad definition

export interface ContentProblem { part: string; code: string }
export function checkContent(def: AutomationDef, content: unknown):
  { ok: true; content: Content } | { ok: false; problems: ContentProblem[] };
export function differences(a: Content, b: Content): { part: string; before: PartValue; after: PartValue }[];

export interface StaffLimits { rev: number; values: Readonly<Record<string, PartValue>>; complete: boolean }
export interface Act { name: string; facts: Readonly<Record<string, PartValue>> }
export type ActAnswer =
  | { ok: true }
  | { ok: false; code: string; kind: 'never' | 'output' | 'most' | 'fact_missing' | 'unknown_act' };
export function mayAct(def: AutomationDef, limits: StaffLimits, act: Act): ActAnswer;

export interface VersionRow { number: number; origin: 'code' | 'improver' | 'staff'; sha256: string; format: number; content: Content; state: VersionState; limitsRev: number }
export type VersionState =
  | 'written' | 'checking' | 'refused' | 'ready' | 'trial' | 'in_use'
  | 'kept' | 'returned' | 'no_better' | 'undecided' | 'waits_for_staff';
export interface AutomationState {
  inUse: VersionRow | null;
  previous: VersionRow | null;
  trial: null | {
    id: string; testId: string; stage: 1 | 2 | 3 | 4; candidate: VersionRow;
    against: VersionRow; watchedUntil: string; full: boolean;
    /** Tenants as units: this tenant's place in the order (null: not in it) and how many there are. */
    place: number | null; tenants: number | null;
  };
  freeze: boolean;
  base: boolean;
  /** Hashes of versions from code that are `returned`, `refused` or `set_aside`. */
  returnedBases: readonly string[];
  /** The clock of the platform database; no process compares with its own. */
  now: string;
}
export interface Choice {
  /** 0: the base of this process, not registered yet or used as the last resort. */
  number: number;
  content: Content;
  why: 'in_use' | 'candidate' | 'old_in_trial' | 'previous' | 'base' | 'watch_silent' | 'unreadable';
  /** True when the unit was drawn and this is the version of its arm: its failures count for the split. */
  counted: boolean;
}
export interface ChooseInput {
  takesPart: boolean; limitsRev: number;
  /** Hash of this process's own base. */
  baseSha256: string;
  /** The arm this unit was drawn for; null when it was not drawn. */
  arm: 'new' | 'old' | null;
  /** Only when `state` is null because it could not be read: the last state read, at most 5 minutes old. */
  remembered: AutomationState | null;
}
/** The one question of section 5.4. Asked before a unit is drawn. */
export function drawOpen(state: AutomationState | null, input: Omit<ChooseInput, 'arm'>): boolean;
export function choose(def: AutomationDef, state: AutomationState | null, input: ChooseInput): Choice;

export interface Total { n: number; sum: number; squares: number }
/** `share`: of the draw; 0.5 for grades, which come in pairs. */
export interface StageTotals { share: number; new: Total; old: Total }
export function harm(stages: readonly StageTotals[], p: {
  mean: number; type: FigureDef['type']; better: FigureDef['better']; nonZero?: { new: number; old: number };
}): { enough: boolean; harm: number; lower: number; worse: boolean };
/** Leavers are handed in with the worst change: -1 for 'more', +1 for 'less'. */
export function harmOfTenants(changes: { new: readonly number[]; old: readonly number[] }, better: FigureDef['better']):
  { enough: boolean; worse: boolean };
export function splitByChance(newUnits: number, oldUnits: number, share: number): number; // the probability
/** Index: failing units of the old version, 0 to 200. Value: least number of the new one that sends it back. */
export function splitLeast(share: number): readonly number[];
/** Section 5.4, a burst. `highest`: different failing units in the worst 10 minutes. Null below 7 days of history. */
export function burstLeast(highest: number, daysOfHistory: number, yesterday: number | null): number | null;

export type ReturnCause = 'limit' | 'failures' | 'burst' | 'figure' | 'staff';
export function shouldReturn(facts: ReturnFacts):
  null | { cause: ReturnCause; code: string } | { stay: 'elsewhere' };
export type NextStep =
  | { do: 'stay'; why: 'time' | 'figures' | 'limits_incomplete' | 'frozen' } | { do: 'forward'; to: 2 | 3 }
  | { do: 'replace' } | { do: 'finish' }
  | { do: 'end'; as: 'no_better' | 'undecided' | 'waits_for_staff'; why?: 'too_long' | 'too_few_figures' };
export function nextStep(facts: StageFacts): NextStep;
/** The most units of stage 1, 360 for a grade (closed earlier by pairs); null: the trial cannot begin. Not used for tenants as units. */
export function stageMost(early: FigureDef, before: { mean: number; notZero: number }): number | null;
/** A random order from the trial's id; `first` stays first. */
export function tenantOrder(trialId: string, tenantIds: readonly string[], first: string | null): string[];
/** How many of them are on the new version in a stage. */
export function tenantsOnNew(stage: 1 | 2 | 3 | 4, total: number): number;
export const STAGES: readonly StageRule[];                                        // section 5.5
```

`ReturnFacts`, `StageFacts` and `StageRule` hold the numbers sections 5.4 and 5.5 name; TSI0 writes them.

### 7.2 Server (`packages/server/src/automations/`, TSI1, then TSI2 and TSI3)

```ts
export function registerAutomation(def: AutomationDef, server: AutomationServer): void;

export interface AutomationServer {
  /** What became of past units of this tenant, for the daily totals. Records only through the record store. */
  results(db: TenantDb, units: readonly UnitRow[]): Promise<UnitResult[]>;
  /** One invented or past case. Writes nothing, sends nothing. TSI2. */
  runCase?(input: CaseInput, content: Content, deps: CaseDeps): Promise<CaseOutput>;
  /** Builds the input of a past unit from the tenant's own records. TSI2. */
  pastCase?(db: TenantDb, unit: string): Promise<CaseInput | null>;
  /** What was really answered then, to be graded beside the new answer. TSI2. */
  pastAnswer?(db: TenantDb, unit: string): Promise<CaseOutput | null>;
}

export async function withVersion<T>(
  input: { tenantId: string; key: string; unit: string; signal: AbortSignal },
  run: (v: PickedVersion) => Promise<T>,
): Promise<T>;

export interface PickedVersion {
  number: number;
  content: Content;
  /** 'inbox.reply@12', for the run's own record. */
  label: string;
  /** Checks one act. Every refusal is counted and reported at once. */
  mayAct(act: Act): Promise<ActAnswer>;
  /** To be called inside the automation's own transaction. */
  noteRun(tx: TenantTx, outcome: { ok: true } | { ok: false; code: string } | { quiet: true }): Promise<void>;
}
/** A stop or a take-over, called in the transaction that stores it, in a run or between two. Once per unit and reason; nothing when the
 * unit has not begun or its early figure is finished. */
export function noteQuiet(tx: TenantTx, key: string, unit: string, reason: string): Promise<void>;
/** For acts that waited in a queue: false when the version was returned meanwhile. Not readable: it throws and the job
 * is tried again; 5 minutes after the first try it answers true. */
export function stillInForce(key: string, number: number, firstTriedAt: string): Promise<boolean>;
```

Definer functions in `platform_api`: `automation_state(p_key, p_tenant)`, `automation_content(p_key,
p_number)`, `automation_totals_put(p_tenant, p_key, p_number, p_trial, p_stage, p_day, p_seq, p_totals)`
(TSI1); `automation_replay_put(p_tenant, p_key, p_number, p_counts)`, `automation_ai_begin(p_key, p_purpose,
p_most_micro_usd)` returning an id or null, `automation_ai_end(p_id, p_usage, p_cost)` (TSI2);
`automation_draw(p_trial, p_arm)` returning whether the unit counts, and `automation_problem(p_key, p_number, p_tenant,
p_unit_hash, p_kind, p_code, p_trial, p_stage, p_share_pct, p_counted)` returning whether the version was returned (TSI3).

**Which version a unit gets.** The unit's own row in `tenant.automation_units` decides when the unit has begun
in the open trial. Only a new unit is drawn: `drawOpen`, then part 43's arm (for tenants as units: the place in this part's own order), then `automation_draw`, which counts the draw under the
lock of the trial's row and closes the draw exactly at the cap for both arms. A process killed between the draw and the row draws
again: the cap is reached one unit early, never late.

**One lock order everywhere**: the automation's row first, then the trial's. `automation_draw` takes the first one shared and the second one for update; `automation_problem` and every move of the tick take both for update. A content never changes, so a process keeps it by key and number;
the state is read for every run.

### 7.3 Staff (`packages/api-contract-admin`, `packages/server-admin/src/automations/`)

Permissions `automations.read` and `automations.manage`. Router `automations`:

| Procedure | Permission | Track |
| --- | --- | --- |
| `list`, `get`, `versions`, `differences`, `events` | read | TSI1 |
| `write` (a version of the staff), `putBack` (any version that was in use, with a reason), `switch` (freeze, base) | manage | TSI1 |
| `cases`, `caseRuns`; `gate` (starts the checks of a version of the staff) | read; manage | TSI2 |
| `trials`, `trial` (figures per stage) | read | TSI3 |
| `apply` (a version that is `ready` or waits for staff), `stopTrial` (also ends a version that waits), `release` | manage | TSI3 |
| `spending.get`, `spending.set` (the monthly amount of 5.9) | read, manage | TSI2 |
| `improver.get`, `improver.set` (on or off), `improver.attempts` | read, manage | TSI4 |

The mode and the limits are set through part 43. Every write takes the expected `rev` and is in `platform.staff_audit`;
what the system does is there with no staff id and `source: 'auto'`, as `AUTO_AUDIT` does today.

## 8. What this part asks of others

### 8.1 Of part 43 (chain A)

These are requests to the design of part 43, which does not exist yet; none of them is a fact about code.

| # | Asked | Of |
| --- | --- | --- |
| P1 | A test can be about a thing of kind `automation:<key>`, with the case unit a short text or a tenant | TAB1 |
| P2 | For a unit that has not begun, the version is computed from the test, the unit and the present share, without a write, and is the same when asked again with the same share | TAB1 |
| P3 | The share can grow while the test runs. A unit that has begun keeps its version: **this part's own row of the unit decides that** (`tenant.automation_units`), so part 43 need not remember units of kind `automation:<key>`. The exposure it is told holds the share the unit was drawn with. For tenants as units this part hands in the arm itself, from its own order | TAB1 |
| P4 | A test can be stopped at once by a program | TAB1 |
| P5 | A result can be handed in as totals per stage and version (number, sum, squares), not only one by one | TAB2 |
| P6 | One call answers: new is better, no difference, not enough yet; valid although it is asked daily. `compareRates` of `packages/ads-signals`, named in TAB2's title, is a test for one fixed look and does not give that | TAB2 |
| P7 | The staff list of limits is values by code; each kind of thing brings its own list of codes. It has a revision, and says whether it is complete | TAB3 |
| P8 | `modeOf(kind)` answers *show staff first* or *the AI applies it*, set for one automation, or for all of them in one act (section 18: "one automation, or all"); one automation's own setting wins. It answers the first while the list is not complete | TAB3 |
| P9 | Applying a winner calls a function that the kind registered, and undo calls another | TAB3 |

**Who checks the limits before a version acts.** TAB3 keeps the list, its values and its revision, and checks plans, prices, offers,
websites and texts. For an automation `mayAct` of TSI0 checks, inside the run, with the values TAB3 gives; TAB3 does not check a
second time.

TSI2 and TSI3 look in their first step at what was merged. A missing point is reported to the chain
session, which asks chain A; it is not rebuilt here. **The return does not depend on part 43**: it
changes this part's own row first and tells the test afterwards.

### 8.2 Of tracks that are built before TSI5 and TSI6 (cheap when written so from the start)

| Track | Asked |
| --- | --- |
| TINB4 | The instruction of `extractLeadFacts` is one exported constant, and its caller passes it in; the prompt version is stored with each assessment |
| TKNW2 | Nothing. Playbooks keep their own versions: they are knowledge that staff publish, not an automation |
| TADP | One function gives the rules for a tenant and platform, and one stores the defaults (`policies.setDefault` calls it; TSI6 makes it write a version that needs `apply`); the slow start, "once in 48 hours" and "at most 20 %" are constants outside `PolicyRule.params` |
| TADA | The instruction of `ads.plan` is one exported constant apart from the code that builds the request |
| TWS4 (website building), the tracks TLFR cuts (lead finding), TCH (follow-ups) | **They own the registration of their automation**, with the recipe TSI1 writes into `docs/HOWTO.md` ("Make an automation improvable"). A check in `pnpm check` fails when a file that calls the model is neither registered nor on the list of exceptions with its reason (TSI1, Q44.211) |

## 9. The automations that exist

### 9.1 Where each is connected

| Automation | Key | Unit | Open parts | Early figure | Names the winner | Track |
| --- | --- | --- | --- | --- | --- | --- |
| Facts from a tenant's website (`packages/server/src/knowledge/`) | `knowledge.extract` | page | what to look for, how to word a fact | grade | facts a person left unchanged after 14 days, per page, against the tenant's own mean (ratio: more good facts, not only fewer corrected ones) | TSI1, the first one: it runs in `main` today, writes to nobody and is easy to undo |
| Replies in the inbox | `inbox.reply` | conversation | tone, how to ask, when to offer a meeting, how to close | grade | conversation became a won or qualified lead | TSI5 |
| Qualification of leads | `inbox.leads` | lead | what counts as each fact | grade | share of the wanted facts that are filled and were not corrected | TSI5 |
| Rules of advertising | `advertising.rules` | tenant | thresholds inside ranges, which optional rules are on | leads per money allotted | customers per money allotted | TSI6 |
| Planner of advertising | `advertising.plan` | tenant | how to form campaigns, themes, keywords | the same | the same | TSI6 |
| Texts of advertising | `advertising.text` | tenant | style, angles, how to use facts | the same | leads per money allotted | TSI6 |

Not connected: the AI chat (part 46 decides), the AI step in a tenant's workflow (the instruction is
the tenant's), help with building screens (a person looks at each result).

### 9.2 Advertising, exactly

- **Open**: `PolicyRule.params` inside ranges that TSI6 fixes, and whether `refresh_tired_ad`, `keep_course`
  and `block_wasteful_terms` are on. **Fixed**: `stop_waste` stays on; `move_between_platforms` stays
  off until Meta or a lawyer has confirmed A21; `splitBudget`'s `maxShift` is at most 0.2; modes,
  held trades, the platform order.
- **The guard sees nothing new.** Rules make `Change` objects and `guardChanges` judges them. A
  version can only choose among changes the guard allows. TADK's generated histories (KAD1) are run
  again with changes made by the rules, every open number at an end of its range (KSI 12).
- **What may be compared between tenants, and why nothing is yet.** Design 41, A21, reads Meta's developer policy so that one
  customer's campaign figures serve only that customer, "never between tenants, not as an average
  either, and never as training data". Section 18 of the requirements lets totals be compared. Our reading is that both hold when
  only **our own** data is compared: the money we allotted, and leads and customers in the tenant's CRM. Nobody has
  confirmed that reading for choosing one tenant's rules from another tenant's leads. **So the three automations are registered
  and pass the gate on the invented market, and no real trial across tenants begins** until the written confirmation of design 41
  (section 8.6, `docs/HUMAN_TODO.md` 41-6) covers this fourth point and staff set `release`. Until then a
  new version can only be put in use by staff (`apply`), and stage 4 then looks at touches and failures only. Also after the release, no
  view, click, spending or lead count of a platform enters a figure of this part or reaches the improver.
- **A version changes at a day's end.** `advertising.decide` runs once a day and its decisions are
  unique per account, day, rule and subject. The version of the day is written with the first decision. After a
  return, changes of the returned version that are not sent yet and that raise are dropped; those
  that lower stay.
- Staff rules for one tenant (`tenant.ads_policies`) win over the version.

## 10. Scale, reliability, measurements

`autobuild/COORDINATION.md` section 15 asks four questions.

**At 5,000 tenants.** Replacing and going back change one row for all of them. A run adds one read of the platform and one of the tenant, both by
primary key; a new unit of a trial adds one short lock on the trial's row. The tick reads only the days that changed since it last looked. With 10 automations,
the totals are 50,000 to 100,000 rows a day (one per tenant, automation, version, stage and day) and are
deleted after 180 days: 9 to 18 million rows. Nothing visits all tenants every minute: the tick puts the hourly results job in the queue only for tenants whose totals
say that a unit is due, at most 200 tenants a minute; the daily one is spread over the day by the existing schedule. The tick part has its own
2 seconds and its place before `health` in the fleet tick, so that a slow neighbour cannot make the watcher silent. (KSI 5)

**Killed half-way, or run twice.** The case unit's row is written in the automation's own transaction, so
it exists exactly when the work does. Totals are set from those rows. Moves are compare-and-set.
Work with a model is saved after every call, and a repeated call overwrites its own row. If a tenant's
totals do not arrive (counted units fewer than the draws of an hour ago by more than 10 % **and** by at least 10), the tick does not confirm the trial, and the
candidate stops being given out. (KSI 3)

**The app's normal pages.** No page, no procedure of a page and no start of the app calls anything of
this part. Everything is in jobs and the admin app's tick. They share the platform's connections (4 per process) with pages, so KSI 6 also
measures 500 failures a minute, each of which locks the automation's row for a moment. (KSI 6)

**Off, without a deployment.** Section 5.6. (KSI 11)

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KSI 1 | The eight rules of 5.7 in generated histories, pure | 0 broken in 100,000 | TSI0 | `node tools/kpi/automations-kernel.mjs --only KSI1 --gate` |
| KSI 2 | Equal versions sent back by any rule, with four figures, both slipping on 2 % of units, the caps reached in busy traffic, a mean up to 2 points off, grades in pairs on days up to 0.3 lower or higher, and all of it in working hours with a peak; halved result found | by the four figures together ≤ 5 % of 10,000 at each rate; by each count (failures, `most`, each quiet reason) ≤ 3.5 %; by all together ≤ 15 %; halved result found in ≥ 95 % of 1,000 at base rates of 5 %, 20 % and 80 % | TSI0 | `… --only KSI2 --gate` |
| KSI 3 | The same rules with database, jobs, two workers and killed processes; versions, moves or units counted twice or lost; traffic with working hours, a peak and customers who say stop during a run | 0 in 1,000 histories | TSI3 | `node tools/kpi/automations-server.mjs --only KSI3 --gate` |
| KSI 4 | From the problem to the return: touch, failures, burst; a figure. Acts begun by the returned version more than 20 s later | ≤ 1 s for all of 5,000 tenants; ≤ 5 min after the totals, ≤ 90 min after the unit is finished; 0 by processes that can read the state | TSI3 | `… --only KSI4 --gate` |
| KSI 5 | 5,000 tenants, 10 automations with an open trial of 60 days each: picking a version; one tick | p95 ≤ 10 ms; ≤ 2 s | TSI3 (picking: TSI1) | `… --only KSI5 --gate` |
| KSI 6 | p95 of `records.list` and the home page while trials run and 500 failures a minute are reported, against none; queries added to them | ≤ 1.05 ×; 0 | TSI3 | `… --only KSI6 --gate` |
| KSI 7 | Marks planted in every tenant's records that turn up in a platform table, a request of the improver, or another tenant | 0 | TSI2, again TSI4, TSI5, TSI6 | `… --only KSI7 --gate` |
| KSI 8 | 200 planted bad versions: those that break a limit or a `must` case and reach a customer; clearly worse ones stopped before a customer. 50 equal ones wrongly stopped, with a stand-in that errs at random as a model does | 0; ≥ 95 %; ≤ 10 % | TSI2 | `… --only KSI8 --gate` |
| KSI 9 | Requests to the model before and after connecting, with the base | 100 % byte for byte the same | TSI1, TSI5, TSI6 | the track's tests in `pnpm verify` |
| KSI 10 | Ten versions weakened on purpose: improved on the unseen cases; cost of one attempt | ≥ 7 of 10; ≤ 10 US dollars | TSI4 | `pnpm ai:eval --task automations.improve --live`. **Needs the key**; without it the stand-in proves the loop only |
| KSI 11 | Runs after a switch that still use a candidate, for one tenant and for all | 0 of 1,000 | TSI1, again TSI3 | `… --only KSI11 --gate` |
| KSI 13 | Months above the amount of 5.9, with 20 callers at once and killed calls | 0 of 1,000 | TSI2 | `node tools/kpi/automations-server.mjs --only KSI13 --gate` |
| KSI 12 | Months over a budget or above the money received with the most extreme rules | 0 in 100,000 histories | TSI6 | `node tools/kpi/ads-rules-extreme.mjs --gate` |
| K1, K2 | Isolation, permissions | pass | each | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

Live only, reported by `automations.trial` after launch: how often a new version wins, how much better it is, how
often one goes back.

## 11. Screens

None is built. The staff procedures of 7.3 are complete without one, and nothing of this part needs a
person to work. Lines for `autobuild/UI_DEFERRED.md`, written by the tracks: *Automations* (list, version in use,
trial and its figures, events), *One version* (parts, differences, put back), *Improver* (on, amount,
attempts). TADO (staff overview of advertising) reads `automations.list` and `events`.

## 12. Tracks

| Track | Name | Needs | Steps |
| --- | --- | --- | --- |
| TSI0 | The guards as arithmetic: parts, limits, choosing, returning, stages | none | 9 |
| TSI1 | Every automation as numbered versions, one in use, the previous kept; the first one connected | TSI0 | 14 |
| TSI2 | Safe first: static check, invented cases, past cases inside the tenant, the check before each act, the monthly amount | TSI1, TAB3 | 14 |
| TSI3 | Growing share, watching, automatic return, replacing | TSI2, TAB2 | 17 |
| TSI4 | The improver | TSI2 | 10 |
| TSI5 | Connected: inbox replies and qualification | TSI3, TINB4, TKNW2, TSCH2, TEVL2 | 13 |
| TSI6 | Connected: advertising rules, planner, texts | TSI3, TADP, TADA, TADI, TADC | 12 |

89 steps; the first cut had 56. More because the guards are a track of their own that is proven before
anything uses it, because the last track of the first cut would have waited for the slowest of two
other parts, because running cases in slices of 20 seconds was not counted, and because the review of this design split the
steps that held three or four requirements.

TSI0 and TSI1 (23 steps) can be done while part 43 builds TAB1 to TAB3 (32 steps), so building them one
after the other costs no time. TSI3 and TSI4 can run side by side; TSI5 and TSI6 too.

**Shared files.** Added lines only in `packages/config/src/features.ts`, `packages/db/src/{tenant-tables,
platform-api,contract}.ts`, `packages/server/src/{jobs/index,index}.ts`, `packages/server-admin/src/{fleet/tick,
restore/outside,procedures/index,procedures/delete}.ts`, `packages/api-contract-admin/src/{contract,roles}.ts`,
`.dependency-cruiser.cjs`, `tools/checks/layout.mjs`. `packages/ai-evals/src/run/` is changed by TSI2
only (TEVL2 uses it, so TSI2 looks at that branch first). `packages/server/src/inbox/ai/**` is
changed by TSI5 only, after TINB4, TKNW2 and TSCH2.

**Reviews on Fable** (`autobuild/COORDINATION.md` section 13), eleven in all, named in the specs. Each covers several steps:

| Track | Reviews | Point |
| --- | --- | --- |
| TSI0 | 2: the arithmetic; its proof | 3 |
| TSI1 | 2: definer functions, picking **and the cut between open and fixed** of the first automation; the staff permission | 1, 3 |
| TSI2 | 2: limits in every run **and the gate**; what leaves a tenant | 3, 1 |
| TSI3 | 2: the way back; the whole track | 3 |
| TSI4 | 1: what the improver reads and can reach | 1 |
| TSI5 | 1: **the cut of the prompts**, acts and limits, sending | 3 |
| TSI6 | 1: the money rules, **the cut of rules, planner and texts**, KSI 12 | 2, 3 |

The 70 % rule of that section holds.

## 13. Decisions

| # | Decision | Rejected, and why |
| --- | --- | --- |
| D1 | One pointer for all tenants; the share grows by case units | Copying a version into each tenant with the fleet roll-outs: 5,000 writes to replace and 5,000 to go back, while "at once" is asked |
| D2 | A trial is a test of part 43 | An own way to give out versions: two engines would disagree about who saw what |
| D3 | A fork competes for all tenants | A line of versions per trade or language: the requirement is one version in use for everybody, and each line would have too few cases to decide |
| D4 | Open parts with a kind and a range | Free JSON checked by a list of forbidden things: what is forgotten in the list would be allowed |
| D5 | The guards are one pure package, built and reviewed first | Guards inside each track: each would need its own proof |
| D6 | The decision to go on, win or go back is arithmetic | Letting a model judge: it cannot be proven and can be talked round |
| D7 | A bound that may be looked at any time, with at least 30 of the rarer outcome | A fixed test once a day (`compareRates`): 90 looks are 90 chances of a false alarm, or a very late one |
| D8 | Improver, judge and watcher are not automations with versions | Improving them too: whoever is graded would then change the grader |
| D9 | The old version keeps 10 % for 14 days after it lost | Replacing completely at once: "a figure falling below the old version's" can only be seen while both run |
| D10 | A candidate is given out only while the watcher has confirmed it lately | An alarm when the watcher is silent: somebody would have to act on it, and "our staff nothing" |
| D11 | The improver never reads a tenant's record, not even tenant number one's | Learning from the owner's company: its customers' words could end up in a text every tenant uses |
| D12 | A past case is a reference, built again from the tenant's records when it runs | A copied case: it would outlive the deletion of the record |
| D13 | Totals are set from the tenant's rows | Counters that are added to: a job that runs twice counts twice |
| D14 | In advertising no real trial across tenants until it is confirmed in writing and released; then only our own data | Starting on our own reading of A21: nobody has confirmed it. Platform figures as totals: A21 |
| D15 | The first automation is reading a tenant's website | Inbox replies first: three running tracks change those files, and a mistake there reaches customers |
| D16 | Two feature keys, both off: trials, past cases | One: a tenant may agree to the one and not to the other |
| D17 | A tenant's settings win over a version | The version wins: the customer would lose what it set |
| D25 | One rule says for both versions whether a unit counts | Counting the old side while the draw is closed: it measures the day |
| D26 | Three kinds of limits; `never` rests only on facts that code computes | Output checks as `never`: any prompt slips, so nothing could win |
| D27 | A share grows when an early figure was counted and is not worse | Growing by the clock: half of the customers before anything is known |
| D28 | The base's request stays byte for byte today's | A sentence "these rules win": nothing rests on it, and it would change every request |
| D29 | A process keeps its own base while the version in use came from code; a failed read means base | The stored text always: a rolled-back deployment would run the wrong text, and a fault here would stop replies |
| D30 | One monthly amount for all AI of this part, reserved before each call | An amount for the improver only: the gate and the grading cost more |

The other decisions of the review are in `docs/DECISIONS.md`, "Part 44".

## 14. What stays open for the owner

Written in `docs/OPEN_QUESTIONS.md` as C44.1 to C44.6, each with the default that is built: the list of hard
limits (until staff write it, tests stay small and winners wait for staff), whether past cases of a tenant may be used
inside that tenant (yes, switched off until the contract says it), the monthly amount for all AI of this part (100
US dollars), the 14 days with 10 % for the old version (yes), whether advertising versions may be compared across customers
(no, until confirmed in writing), and whether a company may be moved to a new version of advertising during a trial (yes).

Suggested limits, offered to staff as a draft that they confirm or change (they are not in force before):

| Automation | Code | Kind | Suggested value |
| --- | --- | --- | --- |
| `inbox.reply` | `messages_per_person_day` | most | 6 automatic messages in 24 hours |
| `inbox.reply` | `price_not_listed` | output | fixed in code |
| `inbox.reply` | `discount_percent` | output | 0 |
| `advertising.rules` | `raise_percent` | most | 20, and the constant of advertising stays |
| `advertising.rules` | `changes_per_account_day` | most | 20 |
| `advertising.plan` | `keywords_per_group` | output | 30 |
| `knowledge.extract` | `facts_per_page` | output | 40 |

Not in the list, because they are not limits of a version but checks the inbox makes itself and keeps: nothing after a stop word, nothing while a person has taken over, no change to a lead that is won or lost.

**Lines for `docs/HUMAN_TODO.md`**, written by the last step of the track named. Until they are done nothing runs differently:

| Line | Track |
| --- | --- |
| Confirm or change the limits of each automation in the admin app | TSI2 |
| Set the monthly amount for AI | TSI2 |
| Add `automations.trials` to the plans whose customers take part; first to tenant number one | TSI3 |
| Have the customer contract say that new versions of automations are tried on a share of cases, and that past cases are used inside the customer's own data; then add `automations.replay` | TSI3 |
| Switch the improver on | TSI4 |
| When 41-6 is confirmed with its fourth point: release the three automations of advertising | TSI6 |
