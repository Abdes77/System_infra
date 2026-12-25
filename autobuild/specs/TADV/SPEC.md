# Spec of track TADV: workflow trigger, read-only public report, meters

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 6 (A2, A21), 8.1,
8.3, 8.4 (the events) and 10.1. Step ids: `TADVS01` to `TADVS10`. Migrations: `4190`, `4191`
(tenant), `4193` (platform); `4192` is TADR's (settled 25 December 2026). Branch: `claude/final-build-tadv`. Needs:
TADS in `main`. The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`.

Three small things on top of the server core: a tenant's workflow can start when something happens
in its advertising; a program of the tenant can read the advertising report; and staff see how much
of the module each tenant uses. None of the three can spend, change or start anything in advertising
(design A2: no pass-through, ever). No platform is called. No screen is built.

**Words**

- **Event**: a row of the outbox with a topic, such as `advertising.limit.near`. It holds ids and
  codes only, never an amount, a name or a person.
- **Event trigger**: the new kind of workflow trigger, `event`.
- **Report**: the figures of `adsReport` (TADS): the same numbers the tenant sees in the app.
- **Key**: an API key of a tenant (track T09A). It acts as one role.
- **Meter**: one number per tenant and day in `platform.usage_daily`, which staff see.

## Where the track starts

### What must be in `main`, and how step 1 checks it

Names marked (TADS), (TADY) were read in those tracks' **specs**, (T09A) on its **branch**
`claude/final-build-t09a`, on 22 December 2026; none was merged. The merged code is the truth.

| From | Names |
| --- | --- |
| `packages/server/src/advertising/index.ts` (TADS) | `adsReport`, type `ReportRow` |
| Contract module `advertising` and its folders (TADS) | `packages/api-contract/src/contract/advertising/`, `packages/server/src/procedures/advertising/` |
| Events (TADS Q41.1181) | `advertising.started { only }`, `.stopped { level, cause }`, `.change.applied { changeId, accountId, kind }`, `.limit.near { accountId }` |
| Events (TADY), may be missing | `advertising.funds.received { chargeId, purpose }`, `.funds.failed { chargeId, code }` |
| Event of TADI (beside this track) | `advertising.lead.received { receiptId, accountId, platform, typeId, recordId }` (TADI, Q41.1627) |
| Tables (TADS) | `tenant.ads_accounts`, `ads_changes`, `ads_objects`; `platform.ads_platforms` |
| T09A, may be missing | `context.apiKey` (an `ApiPrincipal` with `kind`), `accessContext`, the stage of `/api/v1`, `role-access.ts` |

### What exists in `main` and is used (read on 22 December 2026)

- **Workflows.** Triggers are `record`, `schedule`, `button`, `webhook`
  (`packages/workflow/src/types.ts`, `schema.ts`). There is no trigger for an event of a module.
  `startRun(db, tx, { workflowId, trigger, startedBy, depth }, options)`
  (`packages/server/src/workflows/runs.ts`) starts a published workflow once per trigger key (unique
  index `(tenant_id, workflow_id, trigger_key)`), counts it against `workflows.runsPerMonth` under a
  lock, and answers `feature_off` when a key of `workflowFeatureUnits(body)` (`refs.ts`) is off,
  also one that was switched off after publishing. The record trigger's job
  (`packages/server/src/jobs/workflows-trigger.ts`) and its index in memory
  (`workflows/triggers.ts`, by tenant and version of the configuration) are the pattern.
- A webhook trigger's formulas read `input.<name>`, typed by `triggerScope` (`scope.ts`) and
  `membersEnv` (`packages/config/src/workflow-check.ts`). The run keeps it in the column `input`.
- `run_as_required` (`packages/config/src/format/stack.ts`): a schedule or webhook workflow must run
  as a role, because no person caused it.
- `tenant.workflow_runs` has the check `workflow_runs_trigger_kind_check` with the four kinds
  (`0820_workflow_runs.sql`).
- **Public procedures.** `publicApi: true` in a procedure's meta
  (`packages/api-contract/src/meta.ts`): scope `tenant`, no `grant`, not `lockExempt`; checked by
  `tools/checks/public-api.mjs`; kept 365 days once exported. Today eight, all `records.*`;
  `packages/api-contract/test/public.test.ts` holds the exact list. The document is
  `packages/api-contract/openapi/v1.json` (`pnpm api:openapi`). **Such a procedure is also open to
  every signed-in member,** because it has no grant. `main` has no handler for `/api/v1` and no
  keys; T09A brings both. There a key acts as one role, holds no grants, and **may call every public
  procedure** whose feature the tenant has.
- `holdsGrant(ctx, 'config.edit.workflows')` (`packages/server/src/context.ts`).
- **Meters.** `platform_api.usage_add` writes `platform.usage_daily (tenant_id, day, metric,
  value)`; an item with `set: true` replaces the number instead of adding
  (`packages/server/src/usage-sweep.ts`, `seats`, `records`). `usage.daily` of the staff API returns
  every metric of a day without a list.
- Feature keys have no switch for all tenants: `plans.setFeature` works per plan,
  `overrides.setFeature` per tenant, both without a deployment and within 30 seconds.

### Beside this track, and files

TADI, TADM, TADP, TADA build at the same time. **Own files:** `packages/workflow/src/events.ts`,
`packages/server/src/jobs/workflows-event-trigger.ts`, `packages/server/src/advertising/reach/`,
`packages/api-contract/src/contract/advertising/public.ts`,
`packages/server/src/procedures/advertising/public.ts`, `packages/server/test/advertising/reach/`,
`tools/kpi/ads-reach.mjs`.

| Existing file edited | Why | Other work there |
| --- | --- | --- |
| `packages/workflow/src/{types,schema,scope,trigger,refs,index}.ts` | the kind `event`, the export of `WORKFLOW_EVENTS` | none on 22 December 2026 (T13F is merged) |
| `packages/workflow/test/{exports,corpus,simulate}.test.ts`, `test/corpus/`, `test/gen.ts`, `packages/config/test/gen.ts`, `docs/WORKFLOWS.md` | exact lists of kinds and exports; a test wants an example of every kind in the document | none known |
| `packages/config/src/{workflow-check.ts,format/stack.ts}` | types of `input`, `run_as_required` | none known |
| `packages/server/src/workflows/{runs,triggers,publish-check,plans,index}.ts`, `procedures/workflows.ts` (its own `run_as_required`) | starting, index, publishing; `index.ts` registers the workflow jobs | T09E (`publish-check.ts`, `procedures/workflows.ts`): merge by hand |
| `packages/api-contract/src/contract/workflows.ts` | `workflowTriggerKindSchema` | none known |
| `packages/builder/src/workflow-editor/list.ts` | its complete `switch` over the kinds: one case, text only | none known |
| `packages/api-contract/test/public.test.ts`, `openapi/v1.json`, `docs/API.md`, `docs/design/part-09.md` (2.9, one sentence) | the ninth public procedure; Q41.2011 | T09A adds two: merge by hand |
| `advertising/report/report.ts` | one member `platform` in `ReportRow`, when TADS did not make it (Q41.2010) | TADC later |
| `advertising/jobs.ts`, the two indexes of `advertising`, `packages/config/src/features.ts`, `packages/i18n/locales/en.json`, `packages/db/src/{platform-api.ts,schema/tenant.ts}`, `tools/ads/platform-switch.mjs` | one line or entry each | all; T09E in `features.ts` |

Never edited: `packages/ads*`, `packages/workflow/src/editor/`, everything else under
`packages/server/src/advertising/`, `jobs/workflows-trigger.ts` (TINT), `usage.ts` (T09A),
`connectors/**`.

## Requirements

### The trigger

**Q41.2001 A trigger for events, with the events as data.** (Part 41, Q41.19) The trigger's JSON:

```ts
export interface EventTrigger {
  kind: 'event';
  /** A topic of WORKFLOW_EVENTS. */
  topic: string;
  /** Start only when each named input has one of these values. At most 5 names, 20 values each. */
  where?: Record<string, string[]>;
}
/** packages/workflow/src/events.ts */
export interface WorkflowEventDef {
  topic: string;
  /** The feature key that must be on besides `workflows.core`. */
  feature: string;
  /** Members of the event's payload a workflow may read, all of type 'text'. */
  inputs: readonly string[];
}
export const WORKFLOW_EVENTS: readonly WorkflowEventDef[];
```

The design calls it the trigger `advertising.event`. It is built as the general kind `event` whose
topics are a closed list, and this track fills in advertising's topics only: another module then
adds one line and no new kind, no migration and no code. **No starter and no offer** is added to
`packages/workflow/src/editor/`: which features a starter needs depends there on the kind alone, so
an event starter would be offered to tenants without advertising. `workflowFeatureUnits` reads the
topic and adds its feature. `where` is JSON compared for equality, never code. Strict shape: an
unknown topic, an input the topic does not have, an empty list, a repeated value is refused at
saving with the path.

**Q41.2002 The topics.** Each with feature `advertising.workflows` (new key, starts off):

| Topic | Inputs |
| --- | --- |
| `advertising.started` | `only` |
| `advertising.stopped` | `level`, `cause` |
| `advertising.change.applied` | `accountId`, `changeId`, `kind` |
| `advertising.limit.near` | `accountId` |
| `advertising.funds.received` | `chargeId`, `purpose` |
| `advertising.funds.failed` | `chargeId`, `code` |
| `advertising.lead.received` | `receiptId`, `accountId`, `platform`, `typeId`, `recordId` |

A topic whose sender is not in `main` yet is listed all the same and simply never comes. A test
reads the payload of each sender that is in `main` and compares it with the inputs. TADX adds
`advertising.test.decided` when it exists. `advertising.funds.lowered` is TADY's own signal to the
watchdog and is not offered. To work on the new lead's **record**, a workflow uses the `record`
trigger that exists: `docs/WORKFLOWS.md` says which of the two to take.

**Q41.2003 What a workflow gets.** `input.<name>` in formulas and conditions, typed `text`, as for a
webhook. A member that is missing or not text is empty; a value is cut at 200 characters; members
not in the list are not passed on. No amount, name, address or platform message can be read, because
the events hold none; a test puts such members into an event and finds them nowhere in the run.

**Q41.2004 Whose rights.** `runAs` must be a role (`run_as_required` also for `event`); `startedBy`
is null. The run has that role's rights and nothing of advertising: **no step type can start, stop,
raise or change advertising, name a platform or read a figure**, and this track adds no step. A test
goes through all step types and all connectors and proves that none reaches `advertising/` or an
advertising connector's operation (they declare none: design A3).

**Q41.2005 Starting.** Job `workflows.event-trigger` (queue `automation`, feature `core`, as the
record trigger has it), subscribed with `onEvent` to each exact topic of the list:
1. The tenant is the job's. Without `workflows.core` or the topic's feature key, or while events are
   switched off for all (Q41.2030), the job ends here: no write, no audit row. The published
   workflows come from the index in memory, which gets a second map by topic, built in the same pass
   (no second read of the configuration).
2. No match: the job ends without a write.
3. A match: `startRun` inside one `ctx.commit`, trigger key `evt:<outbox event id>`, `depth` 1, the
   inputs as `input`. An audit row and one event per match, as the record trigger writes them.
4. Depth 1 is right: an advertising event comes from a person, staff, a platform or the runner, and
   by Q41.2004 no run can cause one directly. A slow circle is thinkable (a workflow marks a lead as
   won, a policy of TADP reacts days later); it is bounded by TADP's own rule of few changes and by
   the month's limit of runs.
5. `where` is compared before the run is made, so a refused event costs no run of the month.

**Q41.2006 Once, killed or twice.** `jobs_done`, the lock of the event's row and the unique trigger
key give one run per event and workflow. A kill before the commit: the job runs again and starts the
run. A kill after it: nothing more happens. **Not started, and not made up for later** (as for every
trigger, `startRun`): a tenant whose billing stage is `restricted` or `shut`. TADS stops advertising
in just these stages, so `advertising.stopped` with the reason unpaid starts nothing;
`docs/WORKFLOWS.md` says so and a test shows it; the notification of TADS reaches the admins all the
same. The monthly limit holds: events over it are counted as `skipped_limit`, not started later.

**Q41.2007 The database.** `tenant/4190_workflow_event_trigger.sql` replaces
`workflow_runs_trigger_kind_check` by one that also allows `event`, `not valid`;
`tenant/4191_workflow_event_trigger_valid.sql` validates it. Two files, because each runs in its own
transaction: the first holds the strong lock only for a moment, the second reads the table without
stopping writers. K4 proves it on a filled table. No table is added.

**Q41.2008 Publishing and showing.** The publish check knows the kind (the role exists, the topic
exists, the feature key is on, else the same codes as for a webhook), and `run_as_required` holds in
both places that have it (`packages/config/src/format/stack.ts` and
`packages/server/src/procedures/workflows.ts`), so that checking and publishing never disagree.
`workflows.list` and `workflows.runs` return the kind `event`. An added value in an answer is
allowed: the contract check compares values of inputs only (`tools/checks/contract.mjs`), the client
does not validate answers, and no screen reads these two today. The builder's list shows its catalog
text.

**Q41.2009 Switching off.** One tenant: `advertising.workflows` off gives `feature_off` at the start
and lets a running run end as any other with a missing key does. All tenants: Q41.2030. Workflows of
other kinds are untouched by both.

### The public report

**Q41.2010 The procedure.** `advertising.public.report`, meta `{ feature: 'advertising.public',
scope: 'tenant', effect: 'read', publicApi: true }`, path `POST /advertising/public/report` in the
document. `advertising.public` is a new key and starts off.

```ts
input:  { from: string; to: string; by: 'platform' | 'day' | 'ad' }  // days, YYYY-MM-DD
output: {
  rows: {
    key: string; label: string; platform: AdsPlatform;
    spendMinor: number; feeMinor: number; currency: string;
    impressions: number; clicks: number; leads: number; customers: number;
    costPerLeadMinor: number | null; costPerCustomerMinor: number | null;
  }[];
  figuresThrough: string | null; leadsFrom: 'crm' | 'platform'; truncated: boolean;
}
```

It is `adsReport` of TADS and nothing else: the same function, the same numbers, no own arithmetic.
`ReportRow` has no `platform` in TADS's spec, and the key of an `ad` row is written nowhere. So
`adsReport` itself gives `platform` with every row: step 1 looks whether TADS made it, else this
track adds the one member there. The platform is never cut out of a key.
- `platform` and `day`: at most 400 days, all rows, `truncated` false. A time series is never cut.
- `ad`: at most 92 days and 2,000 rows; more: `truncated` true. The order is by currency, then
  spending from high to low, then key, so amounts of two currencies are never compared.
- A wrong or too long range is `VALIDATION`. A test compares the answer with `advertising.results`
  for every `by` within these limits, row by row.

No account number, budget, limit, change, plan, lead or person is in the answer. Its shape is kept
for 365 days (`pnpm check:contract`), so only these members are published.

**Q41.2011 Who may read it.** The report shows money, and the procedure may not have a grant in its
meta. So the handler decides, before it reads anything, in one function `mayReadReport(ctx)`:
- **A signed-in person:** holds the grant that `advertising.results` asks for
  (`config.edit.workflows`, `await holdsGrant(…)`: it answers a promise, and a promise alone is
  always true; a test proves the refusal). Without this every member of the tenant could read the
  spending through the ordinary address.
- **A key of a tenant** (T09A): `ctx.apiKey` with `kind` exactly `'api_key'`. The role it acts as is
  read from the published configuration at every call, and `grantsOf(rolesOf(effective, [roleId]))`
  holds the same grant; the raw `body.grants` is never read. A key whose role has no grant, such as
  one made for a website's form, is refused although it may call `records.*`. The key gains nothing
  else by it: T09A gives keys no grants.
- **Anybody else is refused:** every other kind of credential, also one added later, a context whose
  access is not built, a caller this function does not know.

| Case, checked in this order | Answer |
| --- | --- |
| `advertising.public` or `advertising.core` off; the report switched off for all (Q41.2030) | the error of a feature that is off, as the middleware gives it |
| No right | `FORBIDDEN` |
| The right, but no account and no figures | an empty report, as `advertising.results` gives it |

The handler takes its context with the function public procedures use: `accessContext` when T09A is
in `main`; `tenantContext` throws for a key. **If T09A is not in `main`** when step 7 begins, the
handler uses what `main` has, the branch for keys refuses, the cases for keys are written and noted
in `docs/DECISIONS.md`, and the "ready" message names both changes the later track must make (the
context function and the branch). It is never opened "for now".

**Q41.2012 No way to do more.** Design A2 and Google's policy (answer 6169371) allow no programmatic
access to a platform. One public procedure exists, it reads, and a test proves that no other
procedure of the module `advertising` has `publicApi`. The report comes from our database: 1,000
calls send nothing to a platform. Keys have T09A's limit (300 calls a minute) and people that of
`main`; this track adds none.

**Q41.2013 Documents of the API.** `pnpm api:openapi`, `docs/API.md` (what each member means, that
amounts are minor units with a currency, that days are the account's days, that impressions and
clicks are never added over platforms (design A21), how fresh the figures are), the exact list in
`public.test.ts`.

### The meters

**Q41.2020 What is measured.** (`advertising/reach/meters.ts`) Whole numbers per tenant and UTC day:

| Metric | Number |
| --- | --- |
| `advertising.accounts_managed`, `advertising.accounts_connected` | accounts that are `active` now |
| `advertising.campaigns` | campaigns of ours that are active now |
| `advertising.changes` | changes sent on that day (UTC) that ended `applied` |
| `advertising.leads` | Q41.2021 |

**Not measured:** spending and fees (TADY's ledger is the one truth for money; a second count would
differ from it one day), AI use (`ai_tokens.<task>` exists), API calls (`api_calls` exists),
workflow runs (`tenant.workflow_usage` exists). No quota and no price hangs on these numbers: nobody
asked for one, and `defineQuota` can be added when somebody does.

**Q41.2021 How it is counted.** Job `advertising.meters` (queue `bulk`, feature `advertising.core`),
a schedule of 6 hours. It counts from the tables and writes with `set: true`: today's gauges, and
the counters of today and the 14 days before, because a change can end `applied` a day after it was
sent and a lead can wait for days. **So a job that is killed or runs twice, or days that were
missed, cannot count anything double, and a late one is still counted**; what comes later than 14
days is not, and `docs/HOWTO.md` says so. One write per tenant and run. The metrics are a plain list
in `meters.ts`. `advertising.leads` is the sum of `tenant.ads_lead_days` of the day (TADI, Q41.1629;
there a day is the account's own day, and the text of the metric says so): whichever of TADI and
TADV merges second adds this entry. Until then the metric is absent, not 0. A tenant without the
feature costs nothing.

### Switching off, proof, rest

**Q41.2030 All tenants off, without a deployment.** `platform/4193_ads_reach.sql`: `ads_platforms`
gets `events_off_at` and `public_off_at` (used in the row `all`), and the function
`platform_api.ads_reach_off()` → both as booleans. `node tools/ads/platform-switch.mjs
--events-off`, `--public-off`, `--events-on`, `--public-on`, each with `--reason`, writes a staff
audit row. The trigger job and the report read it, kept in memory for at most 30 seconds. Off:
topics of advertising start nothing (they are not started later), the report answers as with the
feature off. If TADS's switch tool or table differs in `main`, step 1 says how.

**Q41.2031 Isolation and permissions.** `packages/server/test/isolation-inputs/advertising-tadv.ts`,
`isolation-jobs/advertising-tadv.ts` (an event of tenant A with ids of tenant B starts nothing in B
and passes no data of B), the function in `isolation-inputs/platform-api.ts`; the matrix
`packages/permissions/test/matrix/` with its own oracle for the report: a person with the grant,
without it, a member of another tenant, a key with and without the grant in its role, a credential
of an invented kind whose role holds the grant (refused), a role that lost it a second ago, a
billing stage that is read-only.

**Q41.2032 KAD20: every event once.** `node tools/kpi/ads-reach.mjs --only KAD20 [--events <n>]
[--seed <n>] [--plant <name>|all] [--gate]`: 10,000 advertising events of 100 tenants, some
delivered twice, the worker killed with `SIGKILL` at least 100 times, two workers: runs missing 0,
runs double 0, runs in another tenant 0. Planted faults that must be found: `key_without_event`,
`commit_after_start`.

**Q41.2033 KAD21: 5,000 tenants.** `--only KAD21`: 5,000 tenants that each send 20 events in one
hour, of which 1,500 have an event workflow: every run starts within 5 minutes with the worker, the
number the cron drain alone carries is recorded; the index stays within its 1,000 tenants in memory
although all 5,000 use it, and a tenant that fell out is read again at most once per event; the
meters of all tenants are written in one hour; p95 of the report with 400 days and 5 accounts at
most 500 ms. p95 of `records.list` while this runs at most 1.05 × without.

**Q41.2034 What it costs the normal pages: nothing.** No code of this track runs in a request but
the report itself. A test counts the statements of `records.list`, `records.create` and the home
page's calls with the track on and off: equal. `pnpm kpi:k6 --gate` for the size of the client,
which gets one text and one case.

**Q41.2035 Documents.** `docs/WORKFLOWS.md` (the section for `event` is made in TADVS03, with its
example; here its last reading), `docs/HOWTO.md` ("Offer an event to workflows", "Add an advertising
meter"), `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (Q41.2030), `docs/DECISIONS.md`,
`docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md` (the report and Q41.2011). `docs/HUMAN_TODO.md`: no
line; the owner has nothing to do.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD20 events lost or started twice, jobs killed or run twice | 0 of 10,000; each planted fault found | `node tools/kpi/ads-reach.mjs --only KAD20 --gate`; `… --plant all --gate` |
| KAD21 5,000 tenants; pages not slowed | runs within 5 min with the worker; report p95 ≤ 500 ms; p95 of `records.list` ≤ 1.05 × | `… --only KAD21 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 failed requests during the upgrade with 4190 and 4191 | `pnpm kpi:k4 --gate` |
| K6 | not worse than at the start | `pnpm kpi:k6 --gate` |

`KAD20` and `KAD21` are new numbers; TADI takes `KAD18` and `KAD19`. Each result goes to
`autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing until the keys are on. Then a workflow can be started by an advertising event, and a program
can read the report. `Deploy:` line: "migrations 4190, 4191 and 4193 run; no variable; nothing new runs but
the meters of tenants that have `advertising.core`".

## Frozen clauses changed

None is expected: `packages/workflow` has no contract test. Lists that grow: feature keys,
procedures, the public document, the test's exact list of public procedures. If a file under
`test/contract/` or `docs/contracts/` must change, `docs/DECISIONS.md` gets the clause and the
reason, `pnpm contract:record` runs, and the change is reviewed independently.

## Out of scope

- Any step, procedure, script function or AI tool that changes advertising; an MCP server (design
  A2).
- API keys, `/api/v1`, their limits: T09A. Outgoing webhooks for these events: T09E's list; a line
  there is a later choice.
- Topics of other modules in `WORKFLOW_EVENTS`. A `where` that is more than equality.
- A quota, a price or a bill on a meter: T06D's way when somebody asks.
- What tenants see of the meters: nothing today. Overviews for staff: TADO.
- Screens (below).

**Points of `NOTES.md` section 8 for this track:** "uses `adsReport`, `figuresOf` and the events
`advertising.started`, `.stopped`, `.change.applied`, `.limit.near` (ids and codes only)": Q41.2002,
2010. `figuresOf` is not needed: the report is the one source.

## Decisions taken by default

1. **The kind is `event`, not `advertising.event`,** with the topics as data (Q41.2001).
2. **The report asks for the grant of the in-app report** although it carries none in its meta
   (Q41.2011). Otherwise any member, and any key made for another purpose, could read the spending.
   Rejected: a new grant (design 8.1: none), a list of allowed roles per tenant (a second place that
   says who may see money).
3. **A key's role decides by its grant here,** although design part 9 (2.9) says "Grants are not
   held by a key (no public procedure needs one)". Now one does. The key still holds none: only this
   handler looks at the role. What follows is said in `docs/API.md`: an existing key whose role is
   an administrator's can read the report once `advertising.public` is switched on.
4. **The migration is only the check of `workflow_runs`** and a switch. The design gives the track
   one number and names no table; nothing else needs one.
5. **Meters are set, not added** (Q41.2021), and hold no money.
6. **A topic is offered before its sender is there,** so TADI, TADY and this track need not wait for
   each other.
7. **`where`** is added: one launch can apply 200 changes, and without it each would use up a run of
   the tenant's month (2,000).
8. **92 days and 2,000 rows for `by: 'ad'`** where the app's own report allows 400 days: a program
   can ask again for the next quarter, and an answer of 100,000 rows helps nobody.
9. **The unpaid stop starts no workflow** (Q41.2006): the rule of `main` for unpaid tenants is not
   opened for one event.
10. **10 steps instead of 6:** the check of what merged with the cases first, the report's rights
    apart from the report's shape, 5,000 tenants, and the documents.

## Screens for later

`TADVS10` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADVS05 | Workflow editor: trigger "When something happens" | Choose an event and, if wanted, values of its inputs; the role is required | `builder.*`, `workflows.*` |

## Step outline

**Models.** The owner's rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13, merged
with the owner's plan): a build step in one package with its tests named: `sonnet`, medium; across
packages, on the database, on concurrency, or one that failed once: `opus`, high; the review of a
step by an agent that did not see the work: "Opus" = `opus`, high. **"Fable"** is the independent
review on `fable`, high, required before the merge: step TADVS07 decides who may read a tenant's
spending. When the account's Fable usage of the week is over 70 %, `opus` at high does it and the
line goes to `autobuild/FABLE_OWED.md`. No step moves or limits money, and none changes which tenant
an event belongs to.

Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and reports `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). No step is
longer than about 770 lines; a longer one is split by its builder's report, not cut.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADVS01 | Check what was merged; cases first | test | Names and shared files checked; under `packages/server/test/advertising/reach/cases/`: right and wrong event workflows with the expected issue, the table of who may read the report worked out by hand, expected meters of 5 tenants, and their reader. Proven by `node tools/verify.mjs --only check` and the reader | `opus` high | Opus | Q41.2001, 2002, 2011 |
| TADVS02 | The database | build | `4190`, `4191`, `4193`, typed method, isolation input, the switch in the tool. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k4 --gate` | `opus` high | Opus | Q41.2007, 2030 |
| TADVS03 | The kind `event` in the format | build | `packages/workflow` with corpus and exact lists, `packages/config`, the contract's value, the builder's list text, the feature keys, the section of `docs/WORKFLOWS.md`. Proven by `pnpm test packages/workflow packages/config packages/builder packages/api-contract` | `opus` high | Opus | Q41.2001 to 2004 |
| TADVS04 | Publishing | build | `publish-check.ts`, `procedures/workflows.ts`, `plans.ts`, both places of `run_as_required`. Proven by `pnpm test packages/server/test/workflows` | `sonnet` medium | Opus | Q41.2008, 2009 |
| TADVS05 | Starting runs | build | The index by topic, the job, `where`, the kill points as fixed cases, the read-only stages. Proven by `pnpm test packages/server/test/advertising/reach packages/server/test/workflows` | `opus` high | Opus | Q41.2003 to 2006, 2009 |
| TADVS06 | The report's shape | build | Contract, handler over `adsReport`, limits, document, `public.test.ts`, `docs/API.md`; closed to everybody until TADVS07. Proven by `pnpm test packages/api-contract packages/server/test/advertising/reach`, `pnpm check:contract` | `opus` high | Opus | Q41.2010, 2012, 2013 |
| TADVS07 | Who may read it | build | `mayReadReport`, the table of answers, matrix rows and oracle first, isolation, the sentence of part 9. Proven by `pnpm kpi:k2 --gate`, `pnpm kpi:k1 --gate` | `opus` high | **Fable** (permissions) | Q41.2011, 2031 |
| TADVS08 | Meters | build | `meters.ts`, the job, `advertising.leads` when TADI is in `main`. Proven by `pnpm test packages/server/test/advertising/reach` | `sonnet` medium | Opus | Q41.2020, 2021 |
| TADVS09 | KAD20, KAD21 | test | `tools/kpi/ads-reach.mjs` in two parts: the killed runs with the planted faults; 5,000 tenants with the statement counts; further isolation cases by an agent that did not see the work; defects repaired at the cause. Over 770 lines it becomes TADVS09A and TADVS09B in the plan. Proven by both commands with `--gate` | `opus` high | Opus | Q41.2031 to 2034 |
| TADVS10 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`, `pnpm check:licences`, K1, K2, K4, K6 against the start; Q41.2035; screens; `docs/KPI_LOG.md` | `sonnet` medium | none | all, Q41.2035 |

**Order.** TADVS01, TADVS02, TADVS03 in turn; TADVS04 and TADVS05 follow in turn. TADVS06 and
TADVS08 need only TADVS02 and may run beside TADVS03 to TADVS05; TADVS07 needs TADVS06. TADVS09
needs TADVS05, TADVS07 and TADVS08; TADVS10 last. At most two agents at a time
(`autobuild/CHAIN_E.md`, difference 8).
