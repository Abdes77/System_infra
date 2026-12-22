# Spec of track T11D: health, alerts, hourly isolation check

Work group S8 of `docs/plan/ROADMAP.md` (health and usage dashboards, alerts, the hourly
isolation check), part 11 of `docs/plan/BUILD_ORDER.md`. The design is
`docs/design/part-11.md`: sections 2.9, 2.20 to 2.22, 3.4, 4.4, 5 (T11D), 8, 9, 10. Requirement
ids `Q11.40` to `Q11.54`; step ids `T11DS01` and so on; platform migration `1110`. Branch
`claude/final-build-t11d`.

Words: a **tick** is one bounded pass of platform-level work, started every minute by the admin
cron route and every 30 seconds by the staff worker. A **snapshot** is the row of
`platform.tenant_health` for one tenant. An **alert rule** returns the conditions true now; the
engine opens, updates and resolves alerts from that.

## Where the track starts

Tracks T02A, T11B and T11C are merged.

- From T02A: the admin cron route `/api/internal/cron` (drain of queue `staff`, then what is left
  of 20 seconds), the staff worker `apps/admin/server/worker.ts`, `jobs.failures` and
  `jobs.workers` read through the `erp_dispatch` connection (`@erp/db/queue`), the Operations
  page. The planner first compares section 10 of `docs/design/part-02.md` with the code.
- From T11B: `probeIsolation()` and `IsolationReport` in `@erp/db`; the metrics `api_errors` and
  `emails_sent`; `tenants.list` with keyset paging and filters; `pnpm kpi:fleet` with KF1.
- From T11C: `runMonthlyCredits(now)` in `packages/server-admin/src/credits/run.ts`.
- Usage per tenant and day is in `platform.usage_daily` (`api_calls`, `api_errors`, `seats`,
  `records`, `emails_sent`, and `storage_bytes` once T03 is merged). Limits per tenant come from
  `platformApi('admin').tenant_runtime(id).limits`.
- Staff permissions are constants in `packages/api-contract-admin/src/roles.ts`.

## Requirements

- **Q11.40 Tables.** `1110_fleet_health.sql` creates `platform.tenant_health`,
  `platform.alerts` and `platform.isolation_checks` exactly as design 3.4.
- **Q11.41 The fleet tick.** `runFleetTick({ budgetMs, now })`
  (`packages/server-admin/src/fleet/tick.ts`) is called by the admin cron route after the drain
  and by the staff worker every 30 seconds; it stops starting new work with less than 2 seconds
  left; two processes never refresh the same page twice at once (job cursor claimed in one
  statement). It runs: health pages every 15 minutes, the alert rules at their intervals, the
  isolation check hourly, `runMonthlyCredits` daily, and deletes `isolation_checks` rows older
  than 90 days.
- **Q11.42 Health snapshot.** Per page of 100 active tenants: one usage query over
  `usage_daily` (7- and 30-day sums, latest values, last active day), open job failures per tenant
  from `jobs.failures` per database, the published configuration version and pins through
  `getPublished(getTenantDb(id, 'admin'))`, the limits from `tenant_runtime`; the state and
  reasons by the rules of design 2.20 (constants in `fleet/rules.ts`). A tenant that cannot be
  read gets state `watch` with reason `unreadable`. No record is read; nothing is written to a
  tenant table.
- **Q11.43 Alert engine.** `defineAlertRule`, `raiseAlert`, `resolveAlert`, `evaluateRules`
  (`fleet/alerts.ts`) behave as design 2.21: one open alert per key; `last_seen_at` updated;
  resolved when the rule no longer returns its key; acknowledged alerts stay open until resolved.
- **Q11.44 Alert rules of this track.** `tenant_bad` (warning), `worker_down` (critical),
  `jobs_failing` (warning), `isolation_defect` (critical), `credits_pending` (info: a computed
  month not applied 6 days after month end), each with its title and body in the catalog,
  parameters only numbers, codes, ids and dates.
- **Q11.45 Alert email.** A new critical or warning alert is emailed once to each address of
  `ALERT_EMAILS` through `sendEmail` (catalog text, link to the alert in the admin app);
  `notified_at` set; without `ALERT_EMAILS` nothing is sent and nothing fails.
- **Q11.46 Hourly isolation check.** `probeIsolation({ role: 'admin' })` over every database id
  of `platform.databases`, once per hour; a row of `isolation_checks`; a defect opens
  `isolation_defect` at once.
- **Q11.47 Credits by themselves.** The tick calls `runMonthlyCredits(now)` once a day (cursor
  `fleet.credits`).
- **Q11.48 Staff procedures.** The six procedures of design 4.4 and the new `tenants.list` input
  `health` and summary field `health`; permissions `fleet.read` (owner, support) and
  `alerts.manage` (owner, support) in `roles.ts`; acknowledge and run leave staff audit rows.
- **Q11.49 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/admin/src/routes/alerts`; a "Health" tab on the tenant page (state,
  reasons, 30 or 90 days of every metric, open job failures with a link to Operations); the
  fleet figures on the admin start page; a health column and filter in the tenant list. Text
  from the catalog; logical directions; browser tests.
- **Q11.50 Isolation and permissions proved.** The T11D cases of design section 5; K2 rows for the
  six procedures and the new `tenants.list` input.
- **Q11.51 Measurement.** KF2 added to `pnpm kpi:fleet`.
- **Q11.52 Documents.** `docs/ARCHITECTURE.md` (fleet tick, health, alerts), `docs/RUNBOOK.md`
  (what each alert means and what to do; the isolation check), `docs/HOWTO.md` ("Add an alert
  rule"), `docs/HUMAN_TODO.md` (design section 8, T11D), `docs/BUILD_REPORT.md`; added lines
  only.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KF2 health pass | every one of 5,000 tenants refreshed within 10 minutes of ticks at the stand-in's pace (one cron call a minute); no tick over its budget | `pnpm kpi:fleet --gate` |
| KF1 tenant list | p95 at most 200 ms at 5,000 tenants, the health filter included | `pnpm kpi:fleet --gate` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass | `pnpm test:e2e` |

## What changes for people using the app

Staff only: a health tab per tenant, an alerts page, emails for critical and warning alerts, a
health filter in the tenant list. Nothing changes for tenants.

## Frozen clauses changed

None. If a frozen test fails because of the new permissions, it is changed under its own record
line and reviewed.

## Out of scope

- The outside uptime checks, status page and phone alerts (item 12.12).
- Alert rules about lifecycle work and rollouts (T11F and T11E add theirs).
- A probe as `erp_client` in production (design 2.22).
- Alerts sent anywhere but email.

## Decisions taken by default

- Health is refreshed every 15 minutes, not on demand.
- `worker_down` fires only when a worker was seen in the last 24 hours, so the stand-in without a
  worker raises nothing.
- Alert emails go out once per alert, not as a digest; a resolved and reopened condition is a
  new alert.
- Thresholds are constants in `fleet/rules.ts`; staff do not edit them.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T11DS05 | Admin: route `alerts` (list, acknowledge, run); "Health" tab on the tenant page (state, reasons, 30 or 90 days of every metric, open job failures linking to Operations); fleet figures on the admin start page; health column and filter in the tenant list; components in `packages/blocks-staff`; `e2e/admin/health.spec.ts`, `e2e/admin/alerts.spec.ts` | the six staff procedures of design 4.4 (part 11, T11DS04), `tenants.list` (`health` input and field) |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T11DS06 → T11DS05, T11DS07 → T11DS06, T11DS08 → T11DS07, T11DS09 → T11DS08; removed: T11DS05.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T11DS01 | Tables and the fleet tick | build | `1110`; `tick.ts`, the calls in the admin cron route and the staff worker; tests of the budget and of two processes. Proven by `pnpm db:migrate`, `pnpm test packages/server-admin/test/fleet` | opus, medium | opus, medium | Q11.40, Q11.41 |
| T11DS02 | Health snapshot | build | `health.ts`, `rules.ts`, tests per rule and for an unreadable tenant. Proven by `pnpm test packages/server-admin/test/fleet/health.test.ts` | opus, medium | none | Q11.42 |
| T11DS03 | Alerts, email, isolation check, credits call | build | `alerts.ts`, the five rules, catalog text, the email, the hourly probe, the daily credits call; tests. Proven by `pnpm test packages/server-admin/test/fleet` | opus, high | opus, high | Q11.43 to Q11.47 |
| T11DS04 | Staff procedures and permissions | build | The six procedures, `tenants.list` health, two permissions, K2 rows. Proven by `pnpm kpi:k2 --gate`, `pnpm test packages/server-admin` | opus, medium | fable, high (permissions) | Q11.48 |
| T11DS05 | Isolation hardening and measurement | harden | The cases of design section 5 (T11D); KF2 in `tools/kpi/fleet.mjs`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:fleet --gate` | opus, high | opus, medium | Q11.50, Q11.51 |
| T11DS06 | Integration | build | The dev stack with a worker and without one: a planted failing job and a planted defect in a scratch schema raise their alerts and send their emails to the fake inbox, then resolve. Proven by `pnpm test packages/server-admin/test/fleet/stack.test.ts`, `pnpm test:e2e` | opus, medium | none | Q11.41 to Q11.47 |
| T11DS07 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:fleet --strict`; `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T11DS08 | Documents | docs | Q11.52 | sonnet, high | none | Q11.52 |

Order: T11DS02 and T11DS03 need T11DS01; T11DS04 needs T11DS02 and T11DS03; T11DS05 and T11DS06 come after every build step.
