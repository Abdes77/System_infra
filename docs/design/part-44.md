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
  compared.
- **The old version comes back by itself.** One forbidden act, a burst of failures, or a figure shown
  to be worse is enough. Coming back is one changed row, so it takes the same moment for one tenant
  as for 5,000.
- **If the watching stops, the new version stops too.** It is only given out while the watcher has
  confirmed it in the last 15 minutes.
- **The improver** writes new versions. It never sees a tenant's record: it reads the version, invented
  cases and totals.
- **Arithmetic decides, not a model.** The AI writes and grades; whether a version moves on, wins or
  goes back is computed from counted results, and that arithmetic is proven on its own.
- Seven tracks, 80 steps. The first two need nothing of another part and can start today. No screen
  is built. Nothing changes for anybody until a feature key is switched on.

## 1. Need by need: what exists, and what is used

Checked on 22 December 2026 in this branch, on the remote branches of the build (their migrations, and a search
of their code for versions, trials, champion and challenger, improver, hold-out) and among open-source
code. **Nothing of this part exists yet.** Tenant workflows are versioned with the tenant's own
configuration, and roll-outs move templates; neither versions an automation of the platform.

### 1.1 From this repository

| Need | Met with | What is missing there |
| --- | --- | --- |
| A platform-owned document in versions | The pattern of `platform.template_versions` (`packages/server-admin/src/config/template-store.ts`) and of `platform.scripts.active_version_id` with `script_versions` and `killed_at`: rows that never change, and a pointer | `packages/config`'s own `publish` and `rollback` take a tenant database and `ConfigDoc`, so they cannot hold a platform document. Their idea is kept: compare-and-set on a revision, versions never edited |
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

A **text part** is placed between fixed text: the fixed frame says before and after it which rules win.
The static check refuses a text that is too long, holds a link, an e-mail address, a telephone
number, an amount of money, a tool name that is not the automation's, a placeholder that is not
declared, or the marks that frame data in the prompt. That check stops mistakes; it is not what the
safety rests on. The safety rests on `mayAct` and the fixed output checks, which do not read the text.

### 5.2 Hard limits, and the check before an act

A limit is data: an act, a fact about it, a comparison and a value.

| Kind | Meaning | Example | A touch means |
| --- | --- | --- | --- |
| `never` | A sound version never tries it | a price that is not in the tenant's list | the version is at fault |
| `most` | Ordinary work can reach it | messages to one person in a day | nothing by itself; counted and compared |

- Limits of the code have a fixed value. Limits of the staff take their value from the list of part 43.
- **Every act of every version is checked, the base included.** A refused act does not happen; the
  automation does its safe thing (hands over to a person, does nothing).
- A fact that is missing refuses the act. That counts as a failure, not as a touch.
- The list is read with each run (at most 30 s old) and has a revision. A candidate checked against an
  older revision is not given out until the tick has checked it again; that takes at most two minutes.
- **Until staff have written the limits of an automation, no version of it replaces another by itself**
  (section 17). Trials run and staff see the result.

### 5.3 The check before a version acts at all

A candidate has to pass all of these, in order. Each result is a row in `automation_events`.

1. **Static**: `checkContent`, the current limits, a content not tried before (same hash: refused).
2. **Invented cases**: every case marked `must` passes in three runs out of three, and the grade on
   the cases the improver never sees is at least that of the version in use, with no criterion lower
   by more than 0.4 (`DEFAULT_THRESHOLDS.maxCriterionDrop`).
3. **Past cases** (only in tenants with `automations.replay`): up to 200 past case units, at most 10
   from one tenant, tenant number one first. The candidate runs on them **inside the tenant, writing
   nothing and sending nothing**. No touch of a `never` limit, not more failures than the version that
   ran then, no lower grade. With no such tenant this step is skipped and the skip is recorded.
4. **Ready.** It waits for its turn: one trial per automation at a time.

### 5.4 When the previous version comes back

`shouldReturn` gets counted results and answers. Four causes:

| Cause | On trial, and in the 14 days after replacing | Later | How fast |
| --- | --- | --- | --- |
| A `never` limit was touched | 1 touch | 3 touches in 24 hours, from at least 2 tenants or 3 case units | In the call that reports the touch |
| Failures of the version (answer not readable, refused by the output check, wrong use of a tool) | At least 3, and a split between new and old that would happen by chance at most once in 1,000 if both were equal | 10 or more in 10 minutes, and at least 5 times the automation's usual number | In the call that reports the failure |
| A figure is worse than the old version's | The lower bound of the harm is above zero | not possible any more: nothing to compare with. The figure is compared with its own last 28 days and staff get a warning | At most 5 minutes after the totals that show it |
| The watcher is silent | 15 minutes on trial, 60 minutes after replacing | does not apply | By itself: `choose` looks at the time |

- **Failures of others do not count**: the model provider down (`ModelUnavailableError`), our database, the
  tenant's settings. They hit both versions, and going back would not help.
- **A limit of kind `most`** is judged like a failure: by the split between new and old.
- **Someone outside can provoke a touch** (a customer who talks the bot into a forbidden promise). The act is
  refused all the same. The worst such a person reaches is the previous version, and an automation
  that returned twice in 7 days starts no trial for 14 days, so it cannot be made to swing.

**"Worse", exactly.** For each case unit that is finished, with `p` = the share the new version had when
the unit was drawn, `m` = the old version's mean before the trial, `w = 4p(1−p)`:

    h =  w · (m − y) / p        for a unit of the new version
    h =  w · (y − m) / (1 − p)  for a unit of the old version

`y` is the result, 0 or 1, or an amount cut off at the 99th percentile of the 28 days before. The mean
of `h` is the harm. With `t` finished units, mean `H` and standard deviation `s`:

    r = sqrt((−2·ln(2a) + ln(1 − 2·ln(2a))) / 500)
    L = H − s · sqrt( 2(t·r² + 1) / (t²·r²) · ln(1 + sqrt(t·r² + 1) / (2a)) )

The version goes back when `L > 0`. This bound may be looked at as often as one likes. It needs only
the number, the sum and the sum of squares per stage and version, so no single result leaves a tenant.
Conditions: `a = 0.05 / 4`, at most four figures; at least 50 finished units in each version; and
**at least 15 of the rarer outcome expected in each** (`n · min(m, 1 − m) ≥ 15`; for amounts, 15
that are not zero). A unit is finished a fixed time after it began, not when its result comes in; else
quick results would count more.

Simulated for this design (3,000 pairs of equal versions, 1,000 pairs of unequal ones, stages of
1,000, 3,000, 3,000 and 5,000 units with the shares of section 5.5, one figure):

| Old | New | Sent back | Units the new version had by then (median) |
| --- | --- | --- | --- |
| 2 % | 2 % | 0.4 % | |
| 5 % | 5 % | 1.1 % | |
| 20 % | 20 % | 1.1 % | |
| 80 % | 80 % | 0.3 % | |
| 5 % | 2.5 % | 98.4 % | 478 |
| 20 % | 10 % | 100 % | 106 |
| 20 % | 15 % | 97.9 % | 625 |
| 80 % | 70 % | 100 % | 251 |

Without the condition of 15, equal versions at 5 % were sent back in 9 % of the runs. That is why it is there.

**When the case unit is a tenant** (advertising), a result keeps changing while the version runs, and this bound
does not hold. There the comparison is made three times only, at the end of stages 1 to 3: each
tenant's change against its own 28 days before, new against old, one-sided Welch test at 0.01, at
least 15 tenants in each. Touches and failures work as above.

### 5.5 Stages

| Stage | Share of new case units | Most units on the new version | Stays at least | Goes on when |
| --- | --- | --- | --- | --- |
| 1 | 5 % | 50 (tenants: 5, tenant number one first) | 24 hours | nothing sent it back, and 20 units are finished or the most is reached |
| 2 | 15 % | 500 (tenants: 50) | 3 days | nothing sent it back |
| 3 | 50 % | no limit | 7 days | part 43 names it the winner |
| 4, in use | 90 % | no limit | 14 days | nothing sent it back: the trial ends and the old version is kept |

- A unit keeps the version it was given, until a return.
- Units that come while the most is reached get the old version and are **not counted**: they were not drawn.
- No winner after 90 days, or "no difference": the version in use stays, the trial ends as `undecided`
  or `no_better`.
- In the mode *show staff first*, or without limits of the staff, stage 3 ends as `waits_for_staff`.
- A tenant without `automations.trials` gets the version in use only, and still gets the winner.
- Fewer than 30 tenants taking part in an automation whose unit is a tenant: no trial starts (`too_few`).

### 5.6 Switches

| Switch | For | Effect | From when |
| --- | --- | --- | --- |
| Feature key `automations.trials` (off) | one tenant | only the version in use, no trial | 30 s |
| Feature key `automations.replay` (off) | one tenant | its past cases are not used | 30 s |
| `freeze` | all, one automation, one tenant | no candidate is given out, nothing new starts. Returns still work | the next run |
| `base` | all, one automation, one tenant | the version of the code runs, this part is out of the way | the next run |
| Improver off, monthly amount | the improver | it writes nothing | the next call |

No switch needs a deployment. `base` for all is the emergency exit: the app then does what it did before this part.

### 5.7 What always holds

Proven by generated histories (KSI 1 pure, KSI 3 with the database and killed processes):

1. A version that was refused, returned or not completely checked is never picked.
2. No act passes a limit.
3. `choose` always answers with a version that can be read.
4. After a return no run picks the returned version, for any tenant.
5. No candidate is picked while frozen, or when the watcher is silent.
6. Two processes that move the same automation: one wins, the other changes nothing.
7. A returned version comes back only by a person's decision, with a reason.

### 5.8 New code

A deployment can change the base. The tick then registers it as a new version with origin `code`.
If the version in use also came from code, the new base is in use at once, as today, and the one before is
kept. If the version in use was improved, the new base has to win like any other. When a developer changes
the parts themselves, `format` goes up; an older version is carried over by `upgrade`, and if that
is not possible the base is in use. While two deployments run side by side, a process that does not
know a version's format uses its own base.

## 6. Data

Block 4400 to 4499: TSI1 4400 to 4409, TSI2 4410 to 4419, TSI3 4420 to 4429, TSI4 4430 to 4439, TSI5
4440 to 4449, TSI6 4450 to 4459. On 22 December 2026 the highest number on any branch was 4106.

| Table | Track | Columns (short) | Rules |
| --- | --- | --- | --- |
| `platform.automations` | TSI1, 4400 | `key` pk, `in_use`, `previous`, `base`, `replaced_at`, `calm_until`, `rev`, `updated_at` | One row per automation. Every move is one `update … where rev = …` |
| `platform.automation_versions` | TSI1, 4400 | pk `(key, number)`, `parent`, `origin` code, improver, staff, `fork`, `format`, `content jsonb`, `sha256`, `state`, `limits_rev`, `created_by`, `created_at` | Unique `(key, format, sha256)`. Only `state` and `limits_rev` may be updated (column grants); content at most 64 KB |
| `platform.automation_events` | TSI1, 4400 | `id`, `key`, `number`, `event`, `code`, `detail jsonb`, `staff_id`, `at` | Insert only |
| `platform.automation_switches` | TSI1, 4400 | pk `(scope, key, tenant_id)`, `freeze`, `base`, `set_by`, `at` | |
| `tenant.automation_units` | TSI1, 4402 | pk `(tenant_id, key, unit, number)`, `test_id`, `stage`, `share`, `began_at`, `runs`, `failures`, `touches`, `most_touches`, `grade_sum`, `grade_count`, `fast`, `result`, `value_minor`, `currency`, `fast_at`, `result_at` | `tenant_fn.protect`. One row per case unit and version, written in the automation's own transaction. No text. Kept 180 days |
| `platform.automation_totals` | TSI1, 4401 | pk `(key, number, stage, tenant_id, day)`, `seq`, `units`, `runs`, `failures`, `touches`, `most_touches`, `figures jsonb` (per figure: n, sum, sum of squares) | Stage 0 is work outside a trial. **Set, not added**: computed from the tenant's rows of that day; a lower `seq` never overwrites a higher one. Kept 180 days |
| `platform.automation_cases` | TSI2, 4410 | `id`, `key`, `part` learn, held, `must`, `input jsonb`, `expect jsonb`, `origin`, `sha256`, `retired_at` | Invented only |
| `platform.automation_case_runs` | TSI2, 4410 | pk `(key, number, case_id, repeat)`, `progress jsonb`, `passed`, `grades jsonb`, `codes text[]`, `done_at` | |
| `platform.automation_ai_use` | TSI2, 4410 | pk `(month, key, purpose)`, `calls`, tokens, `cost_micro_usd` | What the platform pays for: cases, grading, writing |
| `platform.automation_replay_counts` | TSI2, 4410 | pk `(key, number, tenant_id)`, `run`, `failed`, `touched`, `better`, `same`, `worse` | Set, not added. Kept 180 days |
| `tenant.automation_replays` | TSI2, 4411 | pk `(tenant_id, key, number, unit)`, `codes text[]`, `grade`, `old_grade`, `at` | No text. Kept 30 days |
| `platform.automation_trials` | TSI3, 4420 | `id`, `key`, `number`, `against`, `test_id`, `stage`, `stage_since`, `watched_until`, `means jsonb`, `state`, `result jsonb`, `started_at`, `ended_at` | Unique: one open trial per key |
| `platform.automation_problems` | TSI3, 4420 | `key`, `number`, `at`, `tenant_id`, `unit_hash`, `kind`, `code` | Touches and failures of the last 7 days |
| `platform.automation_attempts` | TSI4, 4430 | `id`, `key`, `state`, `parent`, `fork`, `idea`, `candidates jsonb`, `number`, `step`, `at` | The improver's work, saved after each call |

`platform.automation_totals`, `automation_replay_counts`, `automation_problems` and `automation_switches` name a tenant: they go into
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
  kind: 'never' | 'most';
  /** The act it is about: 'send_message'. */
  act: string;
  fact: string;
  op: 'is' | 'in' | 'below' | 'at_most';
  /** Fixed in code, or taken from the staff's list by `code`. */
  value: { fixed: PartValue } | { staff: true };
}

export interface FigureDef {
  /** At most four per automation. */
  key: string;
  type: 'share' | 'amount' | 'grade';
  better: 'more' | 'less';
  /** Hours after the unit began at which it counts as finished. */
  after: number;
  /** Exactly one figure is the result that names a winner. */
  names?: 'winner';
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
  figures: readonly FigureDef[];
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
  | { ok: false; code: string; kind: 'never' | 'most' | 'fact_missing' | 'unknown_act' };
export function mayAct(def: AutomationDef, limits: StaffLimits, act: Act): ActAnswer;

export interface VersionRow { number: number; format: number; content: Content; state: VersionState; limitsRev: number }
export type VersionState =
  | 'written' | 'checking' | 'refused' | 'ready' | 'trial' | 'in_use'
  | 'kept' | 'returned' | 'no_better' | 'undecided' | 'waits_for_staff';
export interface AutomationState {
  inUse: VersionRow | null;
  previous: VersionRow | null;
  trial: null | {
    id: string; testId: string; stage: 1 | 2 | 3 | 4; candidate: VersionRow;
    against: VersionRow; watchedUntil: string; full: boolean;
  };
  freeze: boolean;
  base: boolean;
}
export interface Choice {
  /** 0: the base of this process, not registered yet or used as the last resort. */
  number: number;
  content: Content;
  why: 'in_use' | 'candidate' | 'old_in_trial' | 'previous' | 'base' | 'watch_silent' | 'unreadable';
  /** True only for units drawn by the test. */
  counted: boolean;
}
export function choose(def: AutomationDef, state: AutomationState | null, input: {
  now: string; takesPart: boolean; limitsRev: number; arm: 'new' | 'old' | null;
}): Choice;

export interface Total { n: number; sum: number; squares: number }
export interface StageTotals { share: number; new: Total; old: Total }
export function harm(stages: readonly StageTotals[], p: {
  mean: number; type: FigureDef['type']; better: FigureDef['better']; nonZero?: { new: number; old: number };
}): { enough: boolean; harm: number; lower: number; worse: boolean };
export function harmOfTenants(changes: { new: readonly number[]; old: readonly number[] }):
  { enough: boolean; worse: boolean };
export function splitByChance(newCount: number, oldCount: number, share: number): number; // the probability

export type ReturnCause = 'limit' | 'failures' | 'figure' | 'staff';
export function shouldReturn(facts: ReturnFacts): null | { cause: ReturnCause; code: string };
export type NextStep =
  | { do: 'stay' } | { do: 'forward'; to: 2 | 3 }
  | { do: 'replace' } | { do: 'finish' }
  | { do: 'end'; as: 'no_better' | 'undecided' | 'waits_for_staff' };
export function nextStep(facts: StageFacts): NextStep;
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
  /** Checks one act. A refusal is counted, and reported at once when it is a `never`. */
  mayAct(act: Act): Promise<ActAnswer>;
  /** To be called inside the automation's own transaction. */
  noteRun(tx: TenantTx, outcome: { ok: true } | { ok: false; code: string }): Promise<void>;
}
/** For acts that waited in a queue: false when the version was returned meanwhile. */
export function stillInForce(key: string, number: number): Promise<boolean>;
```

Definer functions in `platform_api`: `automation_state(p_key, p_tenant)`, `automation_content(p_key,
p_number)`, `automation_totals_put(p_tenant, p_key, p_number, p_stage, p_day, p_seq, p_totals)`
(TSI1); `automation_replay_put(p_tenant, p_key, p_number, p_counts)` and `automation_ai_use_add(p_key, p_purpose,
p_usage)` (TSI2; the second adds, so a call repeated after a kill is counted twice: the safe side for an
amount that must not be passed); `automation_problem(p_key, p_number, p_tenant, p_unit_hash, p_kind, p_code)` returning whether
the version was returned (TSI3). A content never changes, so a process keeps it by key and number;
the state is read for every run.

### 7.3 Staff (`packages/api-contract-admin`, `packages/server-admin/src/automations/`)

Permissions `automations.read` and `automations.manage`. Router `automations`:

| Procedure | Permission | Track |
| --- | --- | --- |
| `list`, `get`, `versions`, `differences`, `events` | read | TSI1 |
| `write` (a version of the staff), `putBack` (any version that was in use, with a reason), `switch` (freeze, base) | manage | TSI1 |
| `cases`, `caseRuns`; `gate` (starts the checks of a version of the staff) | read; manage | TSI2 |
| `trials`, `trial` (figures per stage) | read | TSI3 |
| `apply` (a winner that waits), `stopTrial` | manage | TSI3 |
| `improver.get`, `improver.set` (on, monthly amount), `improver.attempts` | read, manage | TSI4 |

The mode and the limits are set through part 43. Every write takes the expected `rev` and is in `platform.staff_audit`;
what the system does is there with no staff id and `source: 'auto'`, as `AUTO_AUDIT` does today.

## 8. What this part asks of others

### 8.1 Of part 43 (chain A). Its design does not exist yet; these are the points it has to hold

| # | Asked | Of |
| --- | --- | --- |
| P1 | A test can be about a thing of kind `automation:<key>`, with the case unit a short text or a tenant | TAB1 |
| P2 | Giving a unit its version is computed, without a write, and is the same when asked again | TAB1 |
| P3 | The share can grow while the test runs; a unit keeps its version; the exposure keeps the share it was drawn with | TAB1 |
| P4 | A test can be stopped at once by a program | TAB1 |
| P5 | A result can be handed in as totals per stage and version (number, sum, squares), not only one by one | TAB2 |
| P6 | One call answers: new is better, no difference, not enough yet; valid although it is asked daily | TAB2 |
| P7 | The staff list of limits is values by code; each kind of thing brings its own list of codes. It has a revision, and says whether it is complete | TAB3 |
| P8 | `modeOf(kind)` answers *show staff first* or *the AI applies it*, and the first while the list is not complete | TAB3 |
| P9 | Applying a winner calls a function that the kind registered, and undo calls another | TAB3 |

TSI2 and TSI3 check in their first step what was merged. A missing point is reported to the chain
session, which asks chain A; it is not rebuilt here. **The return does not depend on part 43**: it
changes this part's own row first and tells the test afterwards.

### 8.2 Of tracks that are built before TSI5 and TSI6 (cheap when written so from the start)

| Track | Asked |
| --- | --- |
| TINB4 | The instruction of `extractLeadFacts` is one exported constant, and its caller passes it in; the prompt version is stored with each assessment |
| TKNW2 | Nothing. Playbooks keep their own versions: they are knowledge that staff publish, not an automation |
| TADP | One function gives the rules for a tenant and platform; the slow start, "once in 48 hours" and "at most 20 %" are constants outside `PolicyRule.params` |
| TADA | The instruction of `ads.plan` is one exported constant apart from the code that builds the request |
| TWS4, the tracks of part 39, TCH | They register their automation themselves with the recipe TSI1 writes into `docs/HOWTO.md` ("Make an automation improvable") |

## 9. The automations that exist

### 9.1 Where each is connected

| Automation | Key | Unit | Open parts | Result that names a winner | Track |
| --- | --- | --- | --- | --- | --- |
| Facts from a tenant's website (`packages/server/src/knowledge/`) | `knowledge.extract` | page | what to look for, how to word a fact | share of facts a person left unchanged after 14 days | TSI1, the first one: it runs in `main` today, writes to nobody and is easy to undo |
| Replies in the inbox | `inbox.reply` | conversation | tone, how to ask, when to offer a meeting, how to close | conversation became a won or qualified lead | TSI5 |
| Qualification of leads | `inbox.leads` | lead | what counts as each fact | share of assessments a person did not correct | TSI5 |
| Rules of advertising | `advertising.rules` | tenant | thresholds inside ranges, which optional rules are on | customers per money allotted | TSI6 |
| Planner of advertising | `advertising.plan` | tenant | how to form campaigns, themes, keywords | the same | TSI6 |
| Texts of advertising | `advertising.text` | tenant | style, angles, how to use facts | leads per money allotted | TSI6 |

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
- **What may be compared between tenants.** Design 41, A21, reads Meta's developer policy so that one
  customer's campaign figures serve only that customer, "never between tenants, not as an average
  either". Section 18 of the requirements lets totals be compared. Both hold when only **our own**
  data is compared: the money we allotted, and leads and customers in the tenant's CRM. No view,
  click, spending or lead count of a platform enters a figure of this part or reaches the improver.
- **A version changes at a day's end.** `advertising.decide` runs once a day and its decisions are
  unique per account, day, rule and subject. The version of the day is written with the first decision. After a
  return, changes of the returned version that are not sent yet and that raise are dropped; those
  that lower stay.
- Staff rules for one tenant (`tenant.ads_policies`) win over the version.

## 10. Scale, reliability, measurements

`autobuild/COORDINATION.md` section 15 asks four questions.

**At 5,000 tenants.** Replacing and going back change one row for all of them. A run adds one read by
primary key. The tick reads only the days that changed since it last looked. With 10 automations,
the totals are 50,000 to 100,000 rows a day (one per tenant, automation, version, stage and day) and are
deleted after 180 days: 9 to 18 million rows. Nothing visits all tenants every minute; the daily job for late
results runs once per tenant and day, spread over the day by the existing schedule. (KSI 5)

**Killed half-way, or run twice.** The case unit's row is written in the automation's own transaction, so
it exists exactly when the work does. Totals are set from those rows. Moves are compare-and-set.
Work with a model is saved after every call, and a repeated call overwrites its own row. (KSI 3)

**The app's normal pages.** No page, no procedure of a page and no start of the app calls anything of
this part. Everything is in jobs and the admin app's tick. (KSI 6)

**Off, without a deployment.** Section 5.6. (KSI 11)

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KSI 1 | The seven rules of 5.7 in generated histories, pure | 0 broken in 100,000 | TSI0 | `node tools/kpi/automations-kernel.mjs --only KSI1 --gate` |
| KSI 2 | Equal versions sent back by any rule; halved result found | ≤ 5 % of 3,000; ≥ 95 % of 1,000 at base rates of 5 %, 20 % and 80 % | TSI0 | `… --only KSI2 --gate` |
| KSI 3 | The same rules with database, jobs, two workers and killed processes; versions, moves or units counted twice or lost | 0 in 1,000 histories | TSI3 | `node tools/kpi/automations-server.mjs --only KSI3 --gate` |
| KSI 4 | From the problem to the return: touch and failures; a figure. Acts begun by the returned version more than 20 s later | ≤ 1 s for all of 5,000 tenants; ≤ 5 min after the totals; 0 | TSI3 | `… --only KSI4 --gate` |
| KSI 5 | 5,000 tenants, 10 automations with an open trial of 60 days each: picking a version; one tick | p95 ≤ 10 ms; ≤ 2 s | TSI3 (picking: TSI1) | `… --only KSI5 --gate` |
| KSI 6 | p95 of `records.list` and the home page while trials run, against none; queries added to them | ≤ 1.05 ×; 0 | TSI3 | `… --only KSI6 --gate` |
| KSI 7 | Marks planted in every tenant's records that turn up in a platform table, a request of the improver, or another tenant | 0 | TSI2, again TSI4, TSI5, TSI6 | `… --only KSI7 --gate` |
| KSI 8 | 200 planted bad versions: those that break a limit or a `must` case and reach a customer; clearly worse ones stopped before a customer. 50 equal ones wrongly stopped | 0; ≥ 95 %; ≤ 10 % | TSI2 | `… --only KSI8 --gate` |
| KSI 9 | Requests to the model before and after connecting, with the base | 100 % byte for byte the same | TSI1, TSI5, TSI6 | the track's tests in `pnpm verify` |
| KSI 10 | Ten versions weakened on purpose: improved on the unseen cases; cost of one attempt | ≥ 7 of 10; ≤ 10 US dollars | TSI4 | `pnpm ai:eval --task automations.improve --live`. **Needs the key**; without it the stand-in proves the loop only |
| KSI 11 | Runs after a switch that still use a candidate, for one tenant and for all | 0 of 1,000 | TSI1, again TSI3 | `… --only KSI11 --gate` |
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
| TSI0 | The guards as arithmetic: parts, limits, choosing, returning, stages | none | 8 |
| TSI1 | Every automation as numbered versions, one in use, the previous kept; the first one connected | TSI0 | 13 |
| TSI2 | Safe first: static check, invented cases, past cases inside the tenant, the check before each act | TSI1, TAB3 | 13 |
| TSI3 | Growing share, watching, automatic return, replacing | TSI2, TAB2 | 14 |
| TSI4 | The improver | TSI2 | 10 |
| TSI5 | Connected: inbox replies and qualification | TSI3, TINB4, TKNW2, TEVL2 | 10 |
| TSI6 | Connected: advertising rules, planner, texts | TSI3, TADP, TADA, TADI, TADC | 12 |

80 steps; the first cut had 56. More because the guards are a track of their own that is proven before
anything uses it, because the last track of the first cut would have waited for the slowest of two
other parts, and because running cases in slices of 20 seconds was not counted.

TSI0 and TSI1 (21 steps) can be done while part 43 builds TAB1 to TAB3 (32 steps), so building them one
after the other costs no time. TSI3 and TSI4 can run side by side; TSI5 and TSI6 too.

**Shared files.** Added lines only in `packages/config/src/features.ts`, `packages/db/src/{tenant-tables,
platform-api,contract}.ts`, `packages/server/src/{jobs/index,index}.ts`, `packages/server-admin/src/{fleet/tick,
restore/outside,procedures/index,procedures/delete}.ts`, `packages/api-contract-admin/src/{contract,roles}.ts`,
`.dependency-cruiser.cjs`, `tools/checks/layout.mjs`. `packages/ai-evals/src/run/` is changed by TSI2
only (TEVL2 uses it, so TSI2 looks at that branch first). `packages/server/src/inbox/ai/**` is
changed by TSI5 only, after TINB4 and TKNW2.

**Reviews on Fable** (`autobuild/COORDINATION.md` section 13): point 3, the guards: TSI0's arithmetic and its
proof, TSI1's picking, TSI2's check before an act, TSI3's return and the whole track. Point 1: the
definer functions, the new staff permission and what leaves a tenant (in the same reviews of TSI1 and
TSI2, and TSI4's reading). Point 3 again: the check before a message is sent (TSI5). Point 2, money: TSI6. Eleven in all, named in the specs. The 70 % rule of
that section holds.

## 13. Decisions

| # | Decision | Rejected, and why |
| --- | --- | --- |
| D1 | One pointer for all tenants; the share grows by case units | Copying a version into each tenant with the fleet roll-outs: 5,000 writes to replace and 5,000 to go back, while "at once" is asked |
| D2 | A trial is a test of part 43 | An own way to give out versions: two engines would disagree about who saw what |
| D3 | A fork competes for all tenants | A line of versions per trade or language: the requirement is one version in use for everybody, and each line would have too few cases to decide |
| D4 | Open parts with a kind and a range | Free JSON checked by a list of forbidden things: what is forgotten in the list would be allowed |
| D5 | The guards are one pure package, built and reviewed first | Guards inside each track: each would need its own proof |
| D6 | The decision to go on, win or go back is arithmetic | Letting a model judge: it cannot be proven and can be talked round |
| D7 | A bound that may be looked at any time, with at least 15 of the rarer outcome | A fixed test once a day (`compareRates`): 90 looks are 90 chances of a false alarm, or a very late one |
| D8 | Improver, judge and watcher are not automations with versions | Improving them too: whoever is graded would then change the grader |
| D9 | The old version keeps 10 % for 14 days after it lost | Replacing completely at once: "a figure falling below the old version's" can only be seen while both run |
| D10 | A candidate is given out only while the watcher has confirmed it lately | An alarm when the watcher is silent: somebody would have to act on it, and "our staff nothing" |
| D11 | The improver never reads a tenant's record, not even tenant number one's | Learning from the owner's company: its customers' words could end up in a text every tenant uses |
| D12 | A past case is a reference, built again from the tenant's records when it runs | A copied case: it would outlive the deletion of the record |
| D13 | Totals are set from the tenant's rows | Counters that are added to: a job that runs twice counts twice |
| D14 | Only our own data is compared in advertising | Platform figures as totals: A21 |
| D15 | The first automation is reading a tenant's website | Inbox replies first: three running tracks change those files, and a mistake there reaches customers |
| D16 | Two feature keys, both off: trials, past cases | One: a tenant may agree to the one and not to the other |
| D17 | A tenant's settings win over a version | The version wins: the customer would lose what it set |

## 14. What stays open for the owner

Written in `docs/OPEN_QUESTIONS.md` as C44.1 to C44.4, each with the default that is built: the list of hard
limits (until staff write it, winners wait for staff), whether past cases of a tenant may be used
inside that tenant (yes, switched off until the contract says it), the monthly amount for the improver (100
US dollars), the 14 days with 10 % for the old version (yes).

Suggested limits, offered to staff as a draft that they confirm or change (they are not in force before):

| Automation | Code | Kind | Suggested value |
| --- | --- | --- | --- |
| `inbox.reply` | `messages_per_person_day` | most | 6 automatic messages in 24 hours |
| `inbox.reply` | `price_not_listed` | never | fixed in code |
| `inbox.reply` | `after_stop_word` | never | fixed in code |
| `inbox.reply` | `discount_percent` | never | 0 |
| `inbox.leads` | `status_won_or_lost` | never | fixed in code |
| `advertising.rules` | `raise_percent` | never | 20, and the constant of advertising stays |
| `advertising.rules` | `changes_per_account_day` | most | 20 |
| `advertising.plan` | `keywords_per_group` | most | 30 |
| `knowledge.extract` | `facts_per_page` | most | 40 |
