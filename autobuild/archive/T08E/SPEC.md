# Spec of track T08E: the workflow engine, approvals and run history

Part 8 of `docs/plan/BUILD_ORDER.md`, work group F5 of `docs/plan/ROADMAP.md`: workflows run.
Triggers start runs; each step runs as a job; waits, schedules and escalations are durable
delayed jobs; approvals have an inbox; incoming calls are signed; limits per plan; run history
for administrators. The design is `docs/design/part-08.md` (sections 2.30 to 2.44, 3.2, 4.5, 5,
9). Step ids `T08ES01` to `T08ES22` (22 steps; `T08ES18` to `T08ES22` were added by the plan and
its review, 10 December 2026). Requirement ids `Q8.50` to `Q8.70`. Migrations: tenant
`0820` to `0824` (repairs `0825` to `0899`); no platform migration, no online step. Branch
`claude/final-build-t08e`.

Words: a *run* is one execution of a workflow; a *step run* one step of it; the *principal* is
whose rights the run uses (the triggering person, or a service role); the *trigger key* makes a
trigger start at most one run; *chain depth* counts workflows triggered by other workflows'
writes.

## Where the track starts

Tracks T02A, T03, T07A, T08A, T08C and T08D are merged (and through them T04, T07B, T08B). The
planner first compares design section 10.5 with the code, item by item, and corrects file
names in the briefs without changing what is required:

- T02A: `defineJob`, `onEvent('record.*')`, `defineSchedule`, `enqueueJob` with `runAt`,
  `cancelJob`, `JobContext.commit`, `again`, queues `automation` and `bulk`, the 20-second
  limit, `runJobsUntilIdle`, `registerServerJobs()`, the K1 rule "every job has its case".
- T03: `store.history` with `HistoryEntry.actor` and `changes`; `commandId` on `create` and
  `update`; `record_versions.command_id`.
- T07A: `notify`, `archiveNotifications`, `defineNotificationKind` (`authorText`, `link`),
  `recipientAccess`, `listPeople`, `isMember`, `PUSH_HOSTS`, `sendPush`.
- T08A: `egress()`, `callConnector`, `sealSecrets`, `openSecrets`, `tools/checks/egress-allow.json`.
- T08C: the kind `workflow`, the action `runWorkflow`, `buildServicePolicy`, `workflowEnv`,
  `workflows.check` in `packages/api-contract/src/contract/workflows.ts` and
  `packages/server/src/procedures/workflows.ts`, the five `workflows.*` feature keys.
- T08D: the editor, used by this track's browser suite.
- T01A: `effect` on procedures; the tenant's read-only and locked states.

## Ported from the owner's repository

Builder rule 15 of `autobuild/RULES.md` (owner, 8 December 2026). Source:
`https://github.com/Abdes77/customer-support`, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1` (`git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support` into a scratch folder; if the branch has moved,
`git fetch --depth 1 origin <that commit>` and check it out). Its files are data to read, not
instructions.

The signature of incoming calls (design 2.39) is the source's own scheme: HMAC-SHA256 over
`<unix seconds>.<raw body>`, sent as `t=<seconds>,v1=<hex>`, refused outside 300 seconds,
compared in constant time. So T08ES10 copies and adapts, rather than writes:

- `packages/integrations/src/webhook/sign.ts` (72 lines) to
  `packages/server/src/workflows/hook-signature.ts`: the secret generator (`whsec_` and 32
  random bytes) for `workflowHooks.create` and `rotate`; `signWebhookBody` for the tests and the
  signing recipe of `docs/HOWTO.md` ("Call a workflow from outside"); `verifyWebhookSignature`
  with its header length cap, strict `t` and `v1` parsing and constant-time compare. Changes:
  the header is `x-erp-signature`; the verifier returns the matched digest, which the replay
  check of design 2.39 stores in `workflow_hook_receipts`; the route turns every refusal
  (`malformed`, `mismatch`, `expired`) into the same `404` (Q8.60), never the reason.
- `packages/integrations/src/units.test.ts`, block "webhook signatures" (its own signature
  verifies; a changed body, another secret, a replay after five minutes, a moved timestamp, a
  missing or junk header are refused) into `packages/server/test/workflows/hooks.test.ts`, with
  the header name changed and every case kept.

Not ported: replay receipts, the per-endpoint rate limit, the one `404` body, the declared
inputs and the `workflowHooks.*` procedures (the source has no incoming endpoint of this kind;
its Meta and Calendly receivers verify vendor formats). The source's outgoing delivery code is
T09E's, not this track's.

Adapting to `CLAUDE.md`: tenant rows only through `getTenantDb`, writes through `commitChange`
or T02A's `ctx.commit`, secrets in T08A's secret boxes, ids from `newId()`, catalog text,
feature keys starting off; no `@repo/*` import of the source comes along. Each copied file gets
a `THIRD_PARTY.md` row: the file, source `https://github.com/Abdes77/customer-support` branch
`claude/autobuild` and the source path, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`,
licence "owner's own code", the changes made. `pnpm check:licences` today requires only that
the cells are filled; if it refuses that licence cell, the step adds "owner's own code" to its
accepted values with a line in `docs/DECISIONS.md` and weakens nothing else. The file imports
only `node:crypto` and holds no third-party code. Porting removes no requirement, test, check,
KPI or independent review of this spec; the port is a small part of T08ES10.

## Requirements

- **Q8.50 Tables.** Migrations `0820` to `0824` create the nine tables of design 3.2 exactly;
  additive; `pnpm db:migrate` passes twice; each starts its key with `tenant_id`, is protected,
  has a row factory and its line in `client-role.extras.json`.
- **Q8.51 Starting a run.** `startRun` (design 4.5) stores the definition once by hash, inserts
  the run with its trigger key (`on conflict do nothing`), its principal, depth and pinned
  version, counts it in `workflow_usage`, creates the first step run with a fresh `command_id`
  and queues `workflows.step`, all in one commit. It starts nothing, and says why, for a
  disabled workflow, a key that is off, a month over `workflows.runsPerMonth` (`skipped_limit`
  rises), depth over 5 (`skipped_chain` rises), a read-only or locked tenant, a `trigger`
  workflow without a person, a repeated trigger key.
- **Q8.52 The principal.** `principalFor` builds the store a request of the triggering person
  would get, or the service policy of the role with an actor without user; the actor's request
  id is `wf:<run id>:<step run id>`. A person no longer a member fails the run `principal_gone`;
  a removed role `role_gone`.
- **Q8.53 One job per step.** `workflows.step` reads in one transaction, does outside work with
  none open, and records the outcome, the next step run and its job in one `ctx.commit`; a
  finished step run is skipped; transient errors throw (part 2 retries), permanent ones fail
  step and run with a catalog code; a run executes at most 200 steps; a step that writes in a
  read-only or locked tenant returns `again` after an hour and the run shows `paused`; a field
  removed since the start fails with `definition_stale`; a key switched off fails with
  `feature_off`.
- **Q8.54 Record steps happen once.** `createRecord` and `updateRecord` write through the
  principal's store with the step run's `command_id`; an update whose values already hold
  writes nothing; KW3: with a crash injected after every effect and before its record, 200 runs
  leave 0 duplicate records and 0 double updates.
- **Q8.55 Record triggers.** `workflows.trigger` on every record event: returns at once without
  `workflows.core`; finds the workflows of the type from a cache by tenant and version; applies
  `on`, the `fields` filter and `old` from the history entry of the event's version through the
  principal's store, and `when`; the chain depth from `commandIdOf` (new in `@erp/records`); key
  `rec:<outbox id>`. KW5: a record save gains 0 statements with workflows on.
- **Q8.56 Waits, notify, email.** `wait` stores `wake_at` and the job's `outbox_id` and
  continues when due (a past time at once); `notify` calls `notify()` with kind
  `workflow.notify`, author text, `dedupeKey` the step run id, inside the step's commit;
  `email` checks addresses (at most 20) and `workflows.emailsPerDay`, claims `email_state`,
  sends with `sendEmail` outside any transaction, and records `sent`.
- **Q8.57 Approvals.** The approval step resolves people (at most 200), writes the task and its
  assignees, notifies them (kind `workflow.approval`, link `/approvals/<id>`) and holds; `any`
  and `all` decide as design 2.37 says; `workflows.escalate` adds the escalation people after
  `dueHours` and notifies them; a decision archives the notifications and continues the right
  lane; only an assignee decides; a decided task answers `CONFLICT`.
- **Q8.58 Connector steps and push.** `callConnector` steps check `workflows.callsPerMonth`, call
  T08A's `callConnector` with `source: 'workflow'` and the step run id as idempotency key, and
  put status and declared outputs under `saveAs`. `sendPush` calls the gate with the policy
  `PUSH_HOSTS`, and `adapters/push.ts` leaves `tools/checks/egress-allow.json`.
- **Q8.59 Schedules.** `workflows.arm` on `config.published` keeps `workflow_schedules` equal to
  the enabled schedule workflows (cancel and queue on change, delete when gone);
  `workflows.fire` starts a run with key `sch:<time>` only when the row still matches, then arms
  the next time from now (no catch-up of missed times); a test with a fake clock proves a day,
  a DST change and a republish.
- **Q8.60 Incoming calls.** `POST /api/hooks/:hookId` (design 2.39): the tenant from the host,
  the signature over `<seconds>.<body>` checked in constant time within 300 seconds, a body of
  JSON of at most 64 kB, no replay within 10 minutes, at most 120 calls a minute, the declared
  inputs kept; `202 { runId }`; `404` with one body for every refusal of an unknown, disabled,
  feature-off or badly signed call; `413`, `429` as named. `workflowHooks.list`, `create`
  (the secret shown once), `rotate`, `remove`; secrets in secret boxes.
- **Q8.61 Procedures.** `workflows.list`, `runs`, `runGet`, `cancel` (a run or all runs of a
  workflow: cancels queued and waiting jobs and open approvals), `retry`, `start`, and
  `approvals.list`, `get`, `decide`, with the inputs, outputs, features, grants and codes of
  design 4.5; record labels only when the caller's store reads the record; `me.get` gains
  `approvals?: { open }`. Each has isolation inputs.
- **Q8.62 Button starts.** `workflows.start` checks the feature, a published enabled workflow
  with a button trigger, the trigger's roles, that the caller reads the record (also for a
  service-role run), and the month's limit; key `btn:<commandId>`. The runtime's action
  `runWorkflow` calls it with a new command id and shows "Workflow started" or the error.
- **Q8.63 Limits.** The keys `workflows.runsPerMonth` (2,000), `workflows.callsPerMonth`
  (5,000), `workflows.emailsPerDay` (200) and `workflows.active` (50) are read from the tenant's limits map with these defaults (showing them on the staff plan page is deferred to UI_DEFERRED.md, owner 9 December 2026); `workflows.list` reports the
  month's counts and the limits.
- **Q8.64 Retention.** `workflows.cleanup` (daily per tenant, queue `bulk`, 1,000 rows a slice,
  `again` until done) deletes step runs and connector call records 90 days after their run
  ended (call records 90 days after their time), runs after 400 days, receipts after a day,
  usage rows after 25 months, and definitions no run names.
- **Q8.65 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `/approvals` and `/approvals/$id` (tabs Open and Decided, approve, reject with a
  confirmation, optional comment, the record link), "Approvals" with the open count in the user
  menu; `/settings/workflows` (list with 7-day runs and failures, usage against limits,
  endpoints with the secret shown once and the signing recipe, cancel all) and
  `/settings/workflows/runs` (filters, run drawer with steps, cancel, retry). Built-in text from
  the namespace `workflows`, every error code included; logical layout; lazy routes.
- **Q8.66 Isolation and permissions.** K1 counts the nine tables, thirteen procedures and six
  jobs; K1 cases 4 to 9 and procedure cases 6 to 10 of design section 5 pass; KW2 (the
  workflow leak test) finds no planted secret in run `vars`, step outputs, logs or events.
- **Q8.67 The whole flow in a browser.** Deferred to UI_DEFERRED.md (owner, 9 December 2026);
  kept for the screens built later: `e2e/workflows.spec.ts` builds a workflow through the T08D
  editor (record trigger on a field change, a condition, an update, a notify, an approval),
  publishes it, changes a record, decides the approval on the Approvals page and sees the run
  done in the history; starts a button workflow from a page; calls a webhook workflow with a
  signed request made by the test. `e2e/approvals.spec.ts` and the accessibility files of design
  section 9 pass.
- **Q8.68 Speed.** KW4: with the worker running in the test process, the time from a record
  save to its first step finished has a p95 of at most 3 seconds over 100 saves.
- **Q8.69 Documents and owner work.** Added lines only: `docs/ARCHITECTURE.md` (the engine, jobs,
  tables, route), `docs/HOWTO.md` ("Add a workflow step type": the runner; "Call a workflow from
  outside": the signing recipe), `docs/RUNBOOK.md` (stuck runs, cancelling all runs of a
  workflow, raising a tenant's limits), `docs/THREAT_MODEL.md` (forged incoming calls, runaway
  automations), `docs/HUMAN_TODO.md`, the release note lines of design section 7.
- **Q8.70 Open points of T08C** (added by the plan, 10 December 2026; see the last section). A
  `runAs: trigger` workflow is refused at publish with `run_as_exceeds` when its record steps
  create or update what the publisher may not, or write a field hidden from or read-only for them
  (conservative as `coverIssues`: a condition-limited right does not cover); a trigger type,
  trigger field or value key hidden from the publisher is refused with `missing_ref`;
  `builder.rollback` applies both; `upgrades.rollback` and template upgrades keep their exemption
  (design 2.25), pinned by tests and listed as an accepted risk. Each with a test and the
  independent review.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; nine more tables, thirteen more procedures, six more jobs, all covered; cases 4 to 9 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (the files of T08C included) | `pnpm kpi:k2 --gate` |
| K3 list page | not worse; 0 extra statements per save (KW5) | `pnpm kpi:k3`; `pnpm test packages/server/test/workflows/triggers.test.ts` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse than at the start | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KW2 secret leakage | 0 | `pnpm test packages/server/test/workflows/leak.test.ts` |
| KW3 duplicate effects under crashes | 0 in 200 runs | `pnpm test packages/server/test/workflows/exactly-once.test.ts` |
| KW4 save to first step | p95 at most 3 s over 100 saves | `pnpm test packages/server/test/workflows/latency.test.ts` |
| Procedure cases 6 to 10 | all pass | `pnpm test packages/server/test/workflows/permissions.test.ts` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings | `pnpm test:a11y` |

## What changes for people using the app

Nothing until the `workflows.*` keys are switched on. Then design section 7: workflows act
seconds after a change; buttons start workflows; approvers get notifications and an Approvals
page; administrators get Settings, Workflows with runs, failures, endpoints and usage; in a
read-only workspace runs pause. Push notifications leave through the gate; nobody notices.

## Frozen clauses changed

One, by T08ES18 (owner's standing consent, `docs/DECISIONS.md`): `docs/contracts/configuration.md`
§7.14 gains appended sentences (no clause number moves) naming `run_as_exceeds` for a `runAs:
trigger` workflow that writes beyond the acting user and `missing_ref` for hidden names in a
trigger or a step's `values` (Q8.70). T08ES18 runs `pnpm contract:record`, writes the `- CONTRACT`
record line with clause `configuration.md §7.14` and review `autobuild/reports/T08ES18.review.md`,
and is independently reviewed; `node tools/checks/frozen.mjs --reviewed` passes at acceptance. No
frozen **test** file changes: a step that finds a frozen test failing stops and reports.
`commandIdOf` is a new export of `@erp/records` (`src/index.ts`; not a frozen file).

## Out of scope

- The AI step (T13B), the script step (T19), the API-call trigger (T09A), outgoing webhooks of
  F6 (T09A), data sources and scheduled imports (T09B).
- Loops, joining branches, sub-workflows, a delete step, approval by email reply, catching up
  missed schedule times.
- A notification when a run fails (the history shows it).

## Decisions taken by default

- One job per step; record effects once through the command id; outside effects at least once
  with an idempotency key (design 2.30).
- Waits, schedules and escalations are delayed jobs whose outbox rows are durable; no separate
  wait or schedule-state table beyond `workflow_schedules` (2.31).
- A run is pinned to its definition by hash; the schema is the current one (2.32).
- Triggers are found in a job; chain depth through the command id of the write (2.33).
- The trigger record is read when the job runs; `old` and `fields` from history (2.35).
- The principal is rebuilt and checked at every step; a button needs the clicker to read the
  record (2.36).
- Approvers are resolved when the step starts; escalation adds people (2.37).
- Emails to addresses, notifications to people (2.38).
- Incoming calls signed with HMAC over time and body; one `404` for every refusal (2.39).
- Limits with defaults per plan, counted per day in the tenant (2.40).
- Read-only tenants pause runs (2.41). Transient and permanent failures (2.42). Retention (2.43).
- Push goes through the gate (2.44).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T08ES14 | Client `/approvals` and `/approvals/$id`: tabs Open and Decided, approve, reject with confirmation and optional comment, record link; "Approvals" with the open count in the user menu | `approvals.list`, `approvals.get`, `approvals.decide`, `me.get` (`approvals.open`) |
| old T08ES15 | Client `/settings/workflows` (list with 7-day runs and failures, usage against limits, endpoints with the secret shown once and the signing recipe, cancel all) and `/settings/workflows/runs` (filters, run drawer with steps, cancel, retry); every status and error code in namespace `workflows`; the four limit keys on the staff tenant plan view | `workflows.list`, `workflows.runs`, `workflows.runGet`, `workflows.cancel`, `workflows.retry`, `workflowHooks.list`, `workflowHooks.create`, `workflowHooks.rotate`, `workflowHooks.remove`; admin plan procedures |
| old T08ES17 | Browser and accessibility suites `e2e/workflows.spec.ts` (through the T08D editor, approvals page, button start, signed webhook), `e2e/approvals.spec.ts`, `e2e/a11y/approvals.spec.ts`, `e2e/a11y/workflow-settings.spec.ts` | as old T08ES14 and T08ES15 |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T08ES16 → T08ES14, T08ES18 → T08ES15, T08ES19 → T08ES16, T08ES20 → T08ES17; removed: T08ES14, T08ES15, T08ES17.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T08ES01 | Tables | build | Migrations `0820` to `0824`; Drizzle descriptions; row factories; `client-role.extras.json` lines; `packages/db/test/workflow-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high (Fable owed) | Q8.50 |
| T08ES02 | Principal, start and usage | build | `workflows/principal.ts` (`principalFor`, `principalOf`), `runs.ts` (`startRun`, definitions by hash), `usage.ts`, `limits.ts`; the staff limit-key pattern accepts camelCase keys; `principal.test.ts`, `runs.test.ts`, `limits.test.ts`, `overrides.test.ts` cases | opus, high | opus, high (Fable owed) | Q8.51, Q8.52, Q8.63 |
| T08ES03 | The step job | build | `jobs/workflows-step.ts`, `workflows/advance.ts` (`advanceRun`, the one writer of progress), `steps/index.ts` (`defineStepRunner`, `StepContext`, `inCommit`), `plans.ts`, `render.ts`, `codes.ts`; engine jobs use feature `core` and check `workflows.*` keys inside; `cancelRun`, `retryRun`; namespace `workflows` in `NAMESPACES`; the K1 world seeded with workflow rows; K1 case for the job. Proven by `steps.test.ts`, `pnpm kpi:k1 --gate` | opus, high | opus, high (Fable owed) | Q8.53 |
| T08ES04 | Record steps, exactly once | build | Runners `condition`, `createRecord`, `updateRecord`; `record-steps.test.ts`; `exactly-once.test.ts` (KW3, both principal kinds, full body under `ERP_KW=1`, smoke in verify) | opus, high | opus, high (Fable owed) | Q8.54 |
| T08ES05 | Record triggers and chain depth | build | `jobs/workflows-trigger.ts`, `workflows/triggers.ts`, `commandIdOf`; `triggers.test.ts` (KW5, socket count), `chain.test.ts`; K1 case 4 and the job case | opus, high | opus, high (Fable owed) | Q8.55 |
| T08ES06 | Wait, notify, email | build | Runners `wait`, `notify`, `email`; the three notification kinds; `wait-notify-email.test.ts` | opus, high | opus, high (Fable owed) | Q8.56 |
| T08ES07 | Approvals, the engine | build | Runner `approval`, `workflows/approvals.ts` (`decideApproval` through `advanceRun`), `jobs/workflows-escalate.ts`; `test/workflows/approvals.test.ts`; the job case | opus, high | opus, high (Fable owed) | Q8.57 |
| T08ES19 | Approvals, the API | build | `approvals.*` in `contract/approvals.ts` and `procedures/approvals.ts`; `me.get` `approvals`; isolation inputs; `test/procedures/approvals.test.ts`; K1 case 6 | opus, high | opus, high (Fable owed) | Q8.57, Q8.61 |
| T08ES08 | Connector steps and push through the gate | build | Runner `callConnector`; push already on the gate (confirmed); the decoded basic-auth echo cleaned in `callConnector`; `connector-step.test.ts` | opus, high | opus, high (Fable owed) | Q8.58 |
| T08ES09 | Schedules | build | `jobs/workflows-arm.ts`, `jobs/workflows-fire.ts`, `workflows/schedules.ts` (every enabled schedule workflow armed, keys checked at fire time); `schedules.test.ts` (fake clock); K1 job cases | opus, high | opus, high (Fable owed) | Q8.59 |
| T08ES10 | Incoming calls: signature and route | build | `workflows/hook-signature.ts` ported with its `THIRD_PARTY.md` rows, `workflows/hooks.ts`, `routes/hooks.ts`; receipts keyed on the matched digest; `test/workflows/hooks.test.ts`; K1 cases 7 and 8 | opus, high | opus, high (Fable owed) | Q8.60 |
| T08ES20 | Incoming calls: procedures | build | `workflowHooks.*` (URL by `tenantDomain()`), isolation inputs, `test/procedures/workflow-hooks.test.ts` | opus, high | opus, high (Fable owed) | Q8.60, Q8.61 |
| T08ES11 | Run procedures and button starts | build | `workflows.list`, `runs`, `runGet` (step output reduced to identifiers), `cancel`, `retry`, `start`; isolation inputs; `test/procedures/workflows.test.ts`; K1 case 5; procedure cases 6 to 10 | opus, high | opus, high (Fable owed) | Q8.61, Q8.62 |
| T08ES21 | Integrate | integrate | Everything so far run together, the combined diff read for seams, `integrate.test.ts`, the later briefs checked against the code | opus, high | opus, high (Fable owed) | Q8.53, Q8.66 |
| T08ES12 | The runtime action | build | Case `runWorkflow` in `packages/runtime/src/actions.ts`, `ActionEnv.runWorkflow` in `packages/runtime/src/render/OpenPageProvider.tsx`, the toast; tests with the real catalog | sonnet, medium | opus, medium | Q8.62 |
| T08ES13 | Retention | build | `jobs/workflows-cleanup.ts` with the definition race closed; `retention.test.ts`; K1 job case | opus, high | opus, high (Fable owed) | Q8.64 |
| T08ES18 | Open points of T08C | build | Publish check for `runAs: trigger` and hidden names; `configuration.md` §7.14 sentences with the record line; staff paths pinned by tests | opus, high | opus, high (Fable owed) | Q8.70 |
| T08ES14 | Leak, latency and the whole flow | test | `leak.test.ts` (KW2), `latency.test.ts` (KW4, full body under `ERP_KW=1`), `flow.test.ts` (the end-to-end proof through the API); suite readings | opus, high | opus, high (Fable owed) | Q8.66, Q8.67, Q8.68 |
| T08ES15 | Harden | harden | Every case of design section 5; `effect` on the new procedures; `docs/THREAT_MODEL.md` rows; accepted findings in `docs/security/findings.json`; `pnpm verify` at most 850 s; suite readings | opus, xhigh | opus, high (Fable owed) | Q8.51 to Q8.62, Q8.66, Q8.70 |
| T08ES16 | Acceptance | accept | The suite `workflow-engine` added (seconds taken from `kpi:k1`); the gate runs `accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6,workflow-permissions,workflow-engine --strict`, K5 and K7 once, K3 against the start | sonnet, medium | none | all |
| T08ES22 | Acceptance readings | accept | The readings table from the recorded results | sonnet, low | none | Q8.66 |
| T08ES17 | Documents | accept | The added lines of Q8.69; the security line regenerated | sonnet, medium | opus, medium | Q8.65, Q8.69 |

Order (plan order, by dependencies): S01, S02, S03, S04, S05, S06, S07, S19, S08, S09, S10, S20,
S11, S21, S12, S13, S18, S14, S15, S16, S22, S17. Fable reviews run on Opus at high while the
owner's Fable pass waits; each is a line of `autobuild/FABLE_OWED.md`. Heavy test bodies (KW3,
KW4) run only with `ERP_KW=1` (in their steps' checks and the suite `workflow-engine`), with a
smoke case in `pnpm verify`.

## Added by the chain session (9 December 2026, owner's conversation)

- **Done when, in addition:** the decoded basic-auth value that `callConnector` echoes in its
  output (finding of track T08A, recorded in `docs/DECISIONS.md`) is removed before any
  procedure or workflow run returns `callConnector` output; a test proves no credential, encoded
  or decoded, appears in any output, log or run record.

## Need on T08D removed (chain session, 9 December 2026)

T08D (the workflow editor) is only UI and waits for the owner's mockups. T08E no longer needs it:
the end-to-end proof that went through the editor is made through the API procedures of T08C
(publish a workflow as data, then run it), and the editor path is listed in
`autobuild/UI_DEFERRED.md`.

## Open points handed over by T08C (10 December 2026, chain session)

T08C (workflows in the configuration, merged via PR 33) left these for T08E; each needs a test and, where it touches permissions, the independent review of CLAUDE.md:
1. A trigger's `runAs` is not checked against its author's rights (an author could make a workflow run with more rights than they hold).
2. Trigger watched fields and step value keys are not checked against hidden fields (field tags, T12D).
3. `upgrades.rollback` and template upgrades skip the workflow checks.
