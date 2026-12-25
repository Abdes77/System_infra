# Review I: what jobs do for a company that has not paid

Independent audit of main `fccd63fb6` (merge of pull request 219), 25 December 2026. Read with
`git show` and in the checkout `c8f94b473`, whose `packages/jobs`, `packages/server/src/jobs`,
`inbox`, `notifications` and `packages/db/migrations` are identical to main (the only difference
under `packages/server/src` is main's new `ai/ads-text`, an AI task and not a job; it refuses in
`restricted` and `shut` itself, `index.ts:243-244`). No product file, test or git state was changed.

The rule: `docs/REQUIREMENTS.md:124-132`. Alert: a notice and e-mails to the payer only, everything
works. Restricted (after 14 days): users read their data, only some features keep working. Shut
(after 30 days): access shut completely except the payment page. The data is kept throughout;
non-payment never deletes data; paying restores access. A trial that ends without payment is
read-only for 30 days, then closed, then deleted as a closed account.

## 1. Answer in short

A job is stopped in three places, and none of them asks the billing stage:

| Gate | Place | What it asks |
| --- | --- | --- |
| Which tenants a schedule queues for | `packages/jobs/src/schedules.ts:95` (`tenantsOf`), `:111` (`wouldRun`); SQL `sweep_tenants`, `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql:466` | `status = 'active'` and the job's feature in the raw `tenant_runtime.features` |
| Whether a queued job runs | `packages/jobs/src/run.ts:317` and `:350` (`decide`) | not `closed`; the job's feature in the raw `tenant_runtime.features` |
| Per-tenant entries of the cron route | `packages/server/src/routes/cron.ts:150` (`sweep_tenants`) | `status = 'active'` |

A failed payment never changes `status` (it stays `active` in alert, restricted and shut, for
ever), and an ended trial is `active` until `billing_advance` closes it after 30 days. The raw
features are the plan's with overrides: what the billing policy takes away on the request path
(`middleware/allowance.ts:45-79`: a trial offer's `features_off`, a policy's `readonly_features`)
is not taken away for jobs. So in alert, restricted, shut and an ended trial **every job runs
exactly as for a paying company, unless its own handler asks the stage**; only a `closed` tenant
is skipped. The handlers that ask the stage themselves are named in section 3; the rest do not.

## 2. Proven findings

All three were shown by one throw-away test run through the real schedule (`runSchedules`), the
real dispatcher and the real runner (`runJob`, `runJobsUntilIdle`), with own tenants put in each
stage (`tenant_billing.past_due_since` 3, 20 and 40 days ago; `trial_ends_at` 5 days ago; a running
trial; `tenants.status = 'closed'`). The stage of every tenant was read back from
`platform_api.billing_state`. Probe and results:
`/tmp/claude-0/s/418002599696/scratchpad/review-e/part3-jobs-probe.test.ts`,
`/tmp/claude-0/s/418002599696/scratchpad/review-e/part3-jobs-result.json`,
`/tmp/claude-0/s/418002599696/scratchpad/review-e/part3-jobs-result-deliver.json` (3 tests passed;
the test file placed in the repository was deleted after each run).

### I1. High: the AI answers customers, and its answers are sent, for a restricted, shut or ended-trial company

- Place: `packages/server/src/inbox/ai/reply/job.ts:267-270` (`activeRuntime` asks only
  `status === 'active'`), `packages/server/src/inbox/send/job.ts:216` (`runSend`, no stage asked),
  and the runner (`packages/jobs/src/run.ts:317,350`).
- Scenario: a company stops paying. 40 days later its access is shut completely, and it stays so
  for ever (non-payment never closes). A customer writes on one of its channels. `inbox.ingest`
  stores the message, `inbox.reply` makes a model call, `inbox.send` delivers the answer. The
  platform pays the AI tokens and, on WhatsApp and SMS channels, the message; the company keeps a
  working AI agent without paying, with no end date.
- Proof: per stage, one customer message staged on a test channel, then the tenant's jobs run.
  `ok`, `restricted`, `shut` and `trial_ended` gave the same: `inbox.ingest:done`,
  `inbox.reply:done`, `inbox.send:done`; 1 model call; one turn `replied`, 15 tokens; the outbound
  row `sent`; 1 delivery on the channel's transport.
- The code already holds the opposite rule three times: `knowledge/extract.ts:509-513` ("stops
  spending while the tenant cannot write"), the workflow step types `ai`, `email`, `notify`,
  `callConnector` (`workflows/steps/index.ts:88-97`, paused in `jobs/workflows-step.ts:253`) and
  main's `ai/ads-text/index.ts:243-244`.
- Smallest repair: the rule of section 4 (neither job is on its list). Without it: in
  `activeRuntime`, also return null when `billingStage` is `restricted` or `shut`, and the same
  check at the top of `runSend`.

### I2. Medium: summaries and instant e-mails with record text go to every member of a shut company

- Place: `packages/server/src/notifications/recipient.ts:40` (`recipientAccess`:
  `runtime?.status !== 'active'`), used by `jobs/notifications-digest.ts:242` and
  `jobs/notifications-deliver.ts:192` (e-mail) and `:246` (push); `packages/jobs/src/schedules.ts:95,111`.
- Scenario: access is shut completely, nobody but the payer may open anything. Each member still
  gets the daily summary and each instant e-mail, with the text of the notification (record
  titles, customer names) and a link they cannot open. In a shut company new notifications keep
  coming from the inbox (customer messages, hand-overs of I1). The platform pays the mail.
- Proof (digest): 7 tenants with 2 members and one pending notification each; the schedule
  `notifications.digest` made due and run once. Queued for 6 of 7 (`sent: 6`); `runJob` answered
  `done` and 2 mails with the record text arrived in each of `ok`, `alert` (past_due),
  `restricted`, `shut`, `trial_ended` (restricted) and a running trial; the `closed` tenant was not
  queued and got 0 mails.
- Proof (instant): `notifications.deliver` in a `shut` tenant: both runs `done`, 2 mails, both rows
  `email_state = 'sent'`, the same as the paying tenant; in the `closed` tenant both runs
  `skipped`, 0 mails, rows still `queued`.
- Smallest repair: the rule of section 4. Without it: `recipientAccess` returns null when the
  stage is `shut` (and `restricted`, if the owner wants no summaries there).

### I3. Medium: jobs keep the features the billing policy took away

- Place: `packages/jobs/src/run.ts:350` and `packages/jobs/src/schedules.ts:111` read
  `tenant_runtime.features`; the request path reads them through `allowanceIn`
  (`packages/server/src/middleware/allowance.ts:76-79`).
- Scenario: a trial offer switches `notifications.email` off for the trial (or any feature that
  costs money: `inbox.ai.reply`, `knowledge.crawl`). On the request path the feature is gone; the
  schedule and the runner still see it and run its jobs. The same code keeps, in `restricted`,
  the features a policy's `readonly_features` removed.
- Proof: the running trial of the digest run had an offer with
  `features_off = {domains.custom, notifications.email}`: the request path's state
  (`runtimeReader().fresh`) held no `notifications.email`, the runner's row held it, the schedule
  queued the job, `runJob` answered `done` and 2 mails were sent. The `readonly_features` half is
  the same two lines and was read, not run.
- Smallest repair: in `decide` and `tenantsOf`, take the features from the allowance
  (`tenantAllowance` semantics: `applyTrial`, then `applyReadOnly`) instead of the raw row; it is
  part of the rule of section 4.

## 3. Every job, per stage

"Stops it" names the first gate that stops the job; "nothing" means it runs as for a paying
company. In **alert** every job runs, which is right (the rule changes nothing but a notice).
In **closed** every job of the client queues is skipped by `run.ts:317` and no schedule or cron
entry reaches the tenant, which is right; it is left out of the table. R = restricted and ended
trial, S = shut.

### Sends or spends

| Job (schedule) | Feature | Writes, sends, spends | Stops it in R / S | Verdict |
| --- | --- | --- | --- | --- |
| `inbox.reply` | `inbox.ai.reply` | AI tokens; a reply or draft record; hand-over notification | nothing | **wrong** (I1) |
| `inbox.send` | `inbox.core` | channel message: WhatsApp, SMS, e-mail, Messenger | nothing | **wrong** for AI replies (I1); members cannot write anyway (request refused) |
| `notifications.digest` (hourly) | `notifications.email` | e-mail with record text | nothing | **wrong** in S (I2); R is the owner's choice |
| `notifications.deliver` | `notifications.inbox` | instant e-mail, push | nothing | **wrong** in S (I2) |
| `records.comments` notify | `records.comments` | notifications, then e-mail through deliver | nothing; comments cannot be written in R/S | harmless |
| `auth.invitation.email` | `core` | invitation e-mail | nothing; inviting is refused in R/S, accepting too (`auth/instance.ts:277`) | harmless; a mail queued just before the stage is still sent |
| `knowledge.crawl` | `knowledge.crawl` | fetches the company's website | nothing; starting one is a request, refused in R/S | wrong only for a crawl already running; low |
| `knowledge.extract` | `knowledge.crawl` | AI tokens | handler, `knowledge/extract.ts:509` (page marked paused) | right |
| `workflows.step` | `core` | records, e-mail, notifications, connector calls, AI tokens | handler, `workflows-step.ts:253`: writing step types wait an hour, again and again; only `condition` and `wait` run | right |
| `workflows.escalate` | `core` | assignee, notification | handler, `workflows-escalate.ts:154` (waits) | right |
| `workflows.fire`, `workflows.trigger` (`workflows.arm` only plans the next occurrence) | `core` | start a run | `workflows/runs.ts:396-401` (`startRun` answers `skipped: read_only`) | right; the occurrence is lost, not caught up |
| `webhooks.fanout`, `webhooks.deliver` | `webhooks.core` | calls to the customer's endpoints | handlers, `webhooks-fanout.ts:72-75`, `webhooks-deliver.ts:117-118` | right |
| `import_schedules.fire` (and `.arm`, daily) | `core` | fetches a data source, imports records | `import-schedules/fire.ts:119-124` (`workspace_read_only`) | right |
| `records.import` | `records.csv` | records | handler, `records-import.ts:357-360` (waits) | right; see note 1 |
| `inbox.email.poll` (60 s) | `inbox.email` | signs in to the company's mailbox, stores mail as records | nothing | R right (data kept); S: wrong, low (the mail waits in the mailbox) |
| `inbox.whatsapp` templates sync (scheduled) | `inbox.whatsapp` | provider call | nothing | S: wrong, low |
| `schedule.calendly.sync`, `schedule.calendars.sync` (300 s) | `schedule.calendly`, `schedule.calendars` | Calendly, Google, Microsoft calls; bookings and calendar events | nothing | S: wrong, low |
| `connections.oauth.refresh` (30 min) | `connectors.oauth` | vendor token calls | nothing | right: must go on, so that paying restores every connection |
| `experiments.tenant-tick` (hourly) | `experiments.core` | index rows, old units purged | nothing | harmless |
| `print.render`, `reports.export.pdf`, `reports.export.xlsx` | `print.templates`, `reports.export` | a file, on a member's request | nothing; in S no request comes | right (reading is allowed in R) |
| `billing.notice` | `core` | e-mail to the payer | nothing | right: must run in every stage |
| `on.<topic>` outbox handlers (domain failing, SSO disabled, staff access started, webhook paused) | `core` | e-mail to the admins | nothing | right (security notices) |

No report is sent by e-mail on a schedule, no reminder job exists besides `billing.notice`, and no
advertising job that spends money is registered on main (`adsManagersJob` of the cron list works
for the whole installation with the platform's own credentials).

### Upkeep, storage and usage (no send, no spend)

| Job (schedule) | Feature | What it does | Stops it in R / S | Verdict |
| --- | --- | --- | --- | --- |
| `inbox.ingest`, inbox media fetch, `inbox.sweep`, inbox routes reconcile | `inbox.core` | stores customer messages and their media as records; repairs half-done rows | nothing | right: messages from WhatsApp cannot be fetched later ("the data is kept") |
| `formula.recalc`, `formula.recompute`, `formula.reconcile`, `records.links.apply`, unique build, number fill, `records.fields.reconcile`, `records.index.fill` (hourly), `records.counts` (600 s), `totals.sync` (60 s), `totals.plan`, `totals.check` (daily) | `core`, `totals.rollups` | derived values, indexes, counts | nothing | right; cost only (section 5) |
| `limits.measure` (900 s), cron `usageSweepJob`, cron `billingAdvanceJob` | `core` | usage, limits, the stage itself | nothing | right: must run |
| `api_keys.audit` (hourly) | `api.keys` | audit rows of key use | nothing | right |
| `files.scan`, `files.sweep` (daily) | `core` | virus verdict; deletes unattached files and files detached 30 days ago | nothing | right: by age, not by payment |
| `lifecycle.sweep`, `records.commands.sweep`, `webhooks.cleanup`, `workflows.cleanup`, `notifications.cleanup` (180 days), `print.outputs.cleanup`, `assistant.files.sweep` (all daily) | `core`, `notifications.inbox` | delete old logs and outputs by their retention | nothing | right: retention, not non-payment |
| `ai.conversations.expire` (daily) | `core` | deletes AI conversations past their keep-days | nothing | right by the retention rule; see note 2 |
| `records.import.sweep` (daily) | `core` | fails imports older than 7 days, deletes their raw rows | nothing | right as decided; see note 1 |
| `sso.domains.recheck` (daily) | `core` | DNS lookup; a domain not proven for 7 days loses `verified_at`, e-mail to admins | nothing | right: by DNS, the same for a paying company |
| `schedule.holds.sweep` (scheduled) | `schedule.core` | keeps booking holds true to the records | nothing | right |
| cron `domainRecheckJob` | - | re-checks custom domains; disconnects one after 48 h of failure, ends portal sessions, mails admins | nothing | right: by DNS |
| cron `emailDailyJob` | - | re-checks sending domains; prunes the e-mail log after 90 days | nothing | right |
| cron `feedExpireJob`, `adsManagersJob`, `fxFetchJob` | - | installation-wide, no tenant data | - | not concerned |
| `staff.tenant_restore.run` | staff queue | staff's restore | exempt from the feature gate | right |

Deleting a company: only the staff's lifecycle tick does it, and only for `status = 'closed'`
(`packages/server-admin/src/lifecycle/auto.ts`, header: "any billing state … is never read as
due"). No job deletes or closes anything because of non-payment; an ended trial is closed by
`billing_advance` after its 30 read-only days, as the rule says.

Note 1 (known decision, not a finding): `records.import` waits while the stage is restricted or
shut, and `records.import.sweep` fails every import older than 7 days and deletes its raw rows
(docs/DECISIONS.md, "T06C plan review round 1"). A company that pays on day 8 finds its paused
import `failed` with `expired` and uploads the file again. No record is lost.

Note 2 (for the owner, not a finding): a company shut for longer than its conversation keep-days
finds its AI conversations deleted when it pays. The retention is by date, so this is the rule
for stored conversations winning over "the data is kept throughout".

## 4. Smallest repair: one rule in the runner

In `decide` (`packages/jobs/src/run.ts`, after line 317), once per run:

1. read the stage (`platform_api.billing_stage`, as `jobs/records-import.ts:336` does) and take
   the features from the allowance instead of the raw row (I3);
2. if the stage is `restricted` or `shut`, the queue is not `staff` and the job's name is not in
   `RUNS_UNPAID`, record the event done and answer `skipped`, exactly as line 350 does for a
   missing feature.

The same test goes into `wouldRun` (`schedules.ts:111`) so that schedules stop queueing these
jobs for a company that stays shut for years. Explicit list `RUNS_UNPAID` (everything else stops):

- must run: `billing.notice`, `limits.measure`, the `on.<topic>` handlers;
- keeps data that cannot be fetched later: `inbox.ingest`, inbox media fetch, `inbox.sweep`,
  inbox routes reconcile, `files.scan`;
- keeps connections alive for the day the company pays: `connections.oauth.refresh`;
- upkeep and retention: the formula, record, totals and counts jobs, `api_keys.audit`, every
  `*.sweep`, `*.cleanup` and `*.expire` job, `sso.domains.recheck`, `schedule.holds.sweep`;
- already wait or refuse by themselves and lose nothing: `records.import`, `workflows.step`,
  `workflows.escalate`, `workflows.arm`, `workflows.fire`, `workflows.trigger`,
  `import_schedules.arm`, `import_schedules.fire`, `webhooks.fanout`, `webhooks.deliver`,
  `knowledge.extract`;
- reading in restricted: `print.render`, `reports.export.pdf`, `reports.export.xlsx`.

Stopped by the rule: `inbox.reply`, `inbox.send`, `notifications.digest`, `notifications.deliver`,
comments notify, `auth.invitation.email`, `knowledge.crawl`, `inbox.email.poll`, the WhatsApp
templates sync, both calendar syncs, `experiments.tenant-tick`. A summary whose rows stay
`pending` is sent after payment; a skipped instant e-mail is not (the notification is in the
inbox). One owner choice: whether members of a **restricted** company (who can still sign in and
read) keep their summaries; if yes, `notifications.digest` and `notifications.deliver` join a
second list that runs in `restricted` only. A change to this gate touches what a tenant may do,
so it needs the independent review of REQUIREMENTS section 12, and a test per list entry.

## 5. Not proven, named as such

- Cost: a shut company is `active` for ever, so `totals.sync` and `inbox.email.poll` (every 60 s),
  the calendar syncs (300 s), `records.counts`, `limits.measure` and the token refresh keep being
  queued for it for years. Read from the shared gate that the digest run exercised; no run of
  these jobs themselves.
- `inbox.email.poll`, the WhatsApp templates sync, the calendar syncs and a running
  `knowledge.crawl` in a shut tenant: verdict from reading (no stage asked anywhere under
  `inbox/`, `schedule/`, `knowledge/crawl*`), not from a run.
- `readonly_features` in restricted (second half of I3): read, not run.

## 6. Not looked at

The request path per stage (public booking page, chat widget, portal, API keys: who may still
trigger a job from outside in a shut tenant); the push half of `notifications.deliver` (read, not
run); real WhatsApp, SMS and e-mail channels (the test channel's transport stood in; no provider
was called); the bodies of the cleanup jobs beyond their headers and statements; the staff
lifecycle tick beyond its header; what happens to events skipped for a closed tenant.

## 7. Left in the test database

Probe tenants named `rvwi…` (17, three of them set `closed` by the probe; the test harness's own
global setup closed stale test tenants on the second run), their `tenant_billing` and
`tenant_overrides` rows, three `platform.trial_offers` rows with code `rvwi-…`, and the schedule
row `notifications.digest` in `jobs.schedules` (synced by the probe, its next run in an hour).
The scratch queue schemas the probe made were dropped by the probe; nothing else was dropped.
