# T11D contract: the fleet tick, health, alerts, the hourly isolation check

Written by the planning agent so that the steps of track T11D build against one set of names.
`docs/ARCHITECTURE.md` describes the code only after T11DS08; until then this file is the
contract. A step that must differ from it keeps the closest correct thing and writes the
difference under "Deviations" in its report and as a line in `docs/DECISIONS.md`. The design is
`docs/design/part-11.md` (2.9, 2.20 to 2.22, 3.4, 4.4, 5 T11D, 10); this file only settles what
the design leaves open. Section 8 holds the test rules every step follows.

## 1. Tables (`packages/db/migrations/platform/1110_fleet_health.sql`, T11DS01)

Exactly design 3.4, additive, in one transaction. `erp_admin` keeps the verbs the default
privileges of `0001` give it. `platform.tenant_health` names a tenant, so it gets a line in
`RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`, treatment `keep`: a snapshot
of measured facts that the next pass rewrites). `platform.alerts` and `platform.isolation_checks`
name no tenant column and need no entry.

`1205_fleet_staff_permissions.sql` (T11DS04) adds `fleet.read` and `alerts.manage` to the
`owner` and `support` rows of `staff.roles`, written like `1201_staff_roles_main_permissions.sql`
(names only added, a changed row gets `version + 1`, running twice changes nothing). It is
numbered after `1200_staff_roles_data.sql` on purpose: the migrator applies files in name order,
and on a fresh database (every scratch database of `pnpm verify`) the `owner` and `support` rows
and the `version` column exist only after `1200`; a number in the part-11 block would run
before it and fail, or leave `support` without the names. `1205` is free in design part 12's
list (`docs/DECISIONS.md`, T11D plan). A test proves the names on a fresh database (the scratch
template) and on one migrated from main.

## 2. Cursors and claims (`packages/server-admin/src/fleet/cursors.ts`, T11DS01)

All fleet positions are rows of the existing `platform.job_cursors (name, cursor, updated_at)`;
`cursor` holds JSON text. No new cursor table, and never a session advisory lock on a pooled
connection. Every claim is one SQL statement whose row lock decides who wins, so two processes
(the admin cron route and the staff worker, or two cron calls) never take the same unit:

- `claimSlot(name, slot, opts)` returns true only for the one caller that moves the cursor
  `name` to `slot` (the hour `2026-12-17T14`, the day `2026-12-17`, or the start of a rule's
  interval); a cursor already at that slot or later returns false.
- `claimPage(name, opts: { now, everySeconds, pageSize, tenantIds? })` returns the next page of
  active tenant ids (`platform.tenants`, `status = 'active'`, ordered by `id`, read on the
  index `tenants_status_id_idx`) and moves the cursor past it in the same statement, or `null`
  when the pass is finished and the next one is not due. A pass starts when `everySeconds` have
  gone by since the start of the previous pass; it ends when a claim finds no tenant after the
  cursor. `tenantIds` (a seam) restricts the walk to those tenants.
- `takeLease(name, holder, opts: { now, seconds })` and `releaseLease(name, holder)`: a lease row
  taken in one statement (free, or expired) and released in one statement (only by its holder).
- A cursor value that cannot be read is treated as empty (start afresh), never as an error.

Cursor names: `<prefix>.health`, `<prefix>.isolation` (the hourly slot), `<prefix>.isolation.running`
(the lease of a running check), `<prefix>.credits`, `<prefix>.rule.<code>`, `<prefix>.sweep`. The
prefix is `fleet` in the product; tests and the KF2 harness pass their own.

## 3. The tick (`packages/server-admin/src/fleet/tick.ts`, T11DS01)

```ts
export type FleetPartName = 'isolation' | 'rules' | 'credits' | 'health' | 'sweep';
export interface FleetContext {
  now: Date;                       // every "is it due" decision uses this clock
  left(): number;                  // milliseconds of the budget still free (from `clock`)
  cursorPrefix: string;
  tenantIds?: readonly string[];   // seam: only these tenants
}
export interface FleetPart { name: FleetPartName; run(ctx: FleetContext): Promise<FleetPartReport> }
export interface FleetPartReport { ran: boolean; units: number; detail?: Record<string, number | string> }
export interface FleetTickOptions {
  budgetMs: number;
  now?: Date;                      // default new Date()
  clock?: () => number;            // milliseconds for the budget; default performance.now
  cursorPrefix?: string;           // default 'fleet'
  tenantIds?: readonly string[];
  parts?: readonly FleetPart[];    // default defaultFleetParts()
}
export interface FleetTickSummary {
  parts: Record<string, FleetPartReport>;
  stoppedEarly: boolean;           // work was left because less than FLEET_STOP_MARGIN_MS was free
  elapsedMs: number;
  errors: string[];                // codes only, never a message or a tenant value
}
export const FLEET_STOP_MARGIN_MS = 2_000;
export const FLEET_CRON_BUDGET_MS = 12_000;   // the most the admin cron route gives the fleet tick
export const FLEET_WORKER_EVERY_MS = 30_000, FLEET_WORKER_BUDGET_MS = 20_000;
// part factories; defaultFleetParts() is [isolationPart(), rulesPart(), creditsPart(), healthPart(), sweepPart()]
export function creditsPart(deps?: { run?: typeof runMonthlyCredits }): FleetPart;   // T11DS01
export function sweepPart(): FleetPart;                                              // T11DS01
export function defaultFleetParts(): FleetPart[];
export function runFleetTick(options: FleetTickOptions): Promise<FleetTickSummary>;
export function startFleetTicks(opts?: { everyMs?: number; budgetMs?: number; tick?: typeof runFleetTick }): { stop(): Promise<void> };
```

- Order of the parts in one tick: `isolation` (when its hour is due), `rules` (each rule whose
  interval is due), `credits` (once a day), `health` (pages until the budget is spent), `sweep`
  (once a day: deletes `platform.isolation_checks` rows older than 90 days). Each step exports
  its part factory and adds it to `defaultFleetParts()`: T11DS01 `creditsPart`, `sweepPart`;
  T11DS02 `healthPart(deps?: HealthDeps)` (in `health.ts`); T11DS03b `rulesPart(rules?, deps?:
  { queueOf?, databaseIds?, workerIds?, includePlatform?, alert?: AlertDeps })` (in
  `alert-rules.ts`; the tick's `tenantIds` pass through) and `isolationPart(deps?: { probe?,
  databaseIds?, alert?: AlertDeps })` (in `isolation.ts`). `alert` carries `env` and `send`, so
  no part's email ever reads `process.env` in a test. **Tests always pass `parts`
  explicitly**, built from these factories with seams, so a part added later never changes what
  an earlier test runs.
- No unit of work (a page, a rule, a part) starts with less than `FLEET_STOP_MARGIN_MS` left. A
  part checks the time it needs BEFORE it claims its slot: it never claims a slot and then skips
  it. A part that throws is reported (`errors`, a code) and the tick goes on with the next part;
  the error goes to `reportError` of `@erp/server` throttled, without tenant values.
- The admin cron route (`packages/server-admin/src/app.ts`, `/api/internal/cron`) calls
  `runFleetTick` after the drain with `min(what is left of the 20-second cron budget since the
  request started, FLEET_CRON_BUDGET_MS)`, also when the dispatch URL is not set, and answers
  `{ drain, fleet }` with the summary (`fleet: null` when the seam is `false`). The rest of the 20 seconds is left for the ticks of later
  tracks (T11E, T11F). `AdminDeps.fleetTick?: false | ((budgetMs: number) =>
  Promise<FleetTickSummary>)` is the seam (default `runFleetTick`); every existing test that
  calls the route with the secret passes a fake or `false`.
- The staff worker (`apps/admin/server/worker.ts`) calls `startFleetTicks()` after the worker
  started, unless `FLEET_TICKS=off` (read once at start; in `.env.example`; set in `.env.e2e`,
  so the browser suite's stack runs no fleet work beside `e2e/admin/credits.spec.ts`). One tick
  of 20 seconds every 30 seconds, never two at once in one process. It stops on the stop signal
  through one combined handle: `stopOnSignal({ id: worker.id, stop: async () => { await
  ticks.stop(); await worker.stop(); } })`, keeping `registerStaffJobs()` before `startWorker(`
  before `stopOnSignal(` (`packages/server/test/request-path/one-reporter.test.ts`) and
  `setTransactionLimitMs` first (`packages/jobs/test/worker-limit.test.ts`).

## 4. Health (`fleet/rules.ts`, `fleet/health.ts`, T11DS02)

```ts
// rules.ts: constants of design 2.20, staff do not edit them
export const HEALTH_RULES = {
  errorsBad: { errors: 50, share: 0.02 }, errorsWatch: { errors: 10, share: 0.005 },
  jobsWatch: 1, jobsBad: 10, nearLimitShare: 0.9, inactiveDays: 14,
} as const;
export type HealthState = 'ok' | 'watch' | 'bad';
export type HealthReasonCode = 'errors_high' | 'jobs_failing' | 'near_limit' | 'inactive' | 'unreadable';
export interface HealthReason { code: HealthReasonCode; metric?: string; value?: number; limit?: number }
export interface HealthFacts { apiCalls7d: number; apiErrors7d: number; openJobFailures: number;
  lastActiveDay: string | null; latest: Record<string, number>; limits: Record<string, number>; today: string }
export function healthOf(facts: HealthFacts): { state: HealthState; reasons: HealthReason[] }; // pure
// health.ts
export const HEALTH_PAGE_SIZE = 100;
export const HEALTH_EVERY_SECONDS = 900;
export interface TenantHealth { tenantId: string; refreshedAt: string; state: HealthState;
  reasons: HealthReason[]; lastActiveDay: string | null; apiCalls7d: number; apiErrors7d: number;
  emails30d: number; aiTokens30d: number; records: number | null; seats: number | null;
  storageBytes: number | null; openJobFailures: number; configVersion: number | null;
  pins: { templateId: string; key: string; version: number }[] }
export interface HealthDeps { tenantDb?: (tenantId: string) => TenantDb; queueOf?: (databaseId: string) => Promise<Queue> }
export function refreshHealthPage(tenantIds: readonly string[], opts: { now: Date; deps?: HealthDeps }): Promise<{ refreshed: number; unreadable: number }>;
export function readTenantHealth(tenantId: string): Promise<TenantHealth | null>;
export function healthPart(deps?: HealthDeps): FleetPart;
```

- The state is the worst reason (`unreadable` is `watch`); no reason is `ok`.
- `near_limit` names the metric: `{ code: 'near_limit', metric: 'seats', value: 9, limit: 10 }`.
- One `usage_daily` query per page (7- and 30-day sums, the latest value of each metric, the
  last day with `api_calls`); open job failures per tenant from `jobs.failures` of each tenant
  database through `@erp/db/queue`, connected as `erp_dispatch`, with the queue opener that
  `packages/server-admin/src/procedures/jobs.ts` already keeps (exported, not copied), and a new
  grouped count `QueueFailures.openCounts(tenantIds?: readonly string[]): Promise<{ total:
  number; byTenant: Map<string, number> }>` in `packages/db/src/queue.ts`; without the dispatch
  URL the failures are not read and count 0. The published version and pins through
  `getPublished(getTenantDb(id, 'admin'))` and the limits through
  `platformApi('admin').tenant_runtime(id)`, as `tenants.get` reads them; up to 8 tenants of a
  page may be read at once. A tenant whose reads throw gets state `watch`, reason `unreadable`,
  and the page goes on. Rows are written with one upsert per page. No record is read; nothing
  is written to a tenant database; no tenant is left set on a pooled connection.
- Only active tenants are refreshed. Readers that count or alert on snapshots (`tenant_bad`,
  `fleet.overview`, the tenant list's filter) join `platform.tenants` and use active tenants'
  snapshots only, so a closed tenant's last snapshot never counts.

## 5. Alerts (`fleet/alerts.ts`, `fleet/text.ts`, `fleet/locales/en.json`, T11DS03)

```ts
export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertSubjectKind = 'platform' | 'database' | 'tenant' | 'rollout' | 'operation';
export type AlertParamKind = 'uuid' | 'day' | 'month' | 'time' | 'count' | 'number' | 'databaseId'
  | readonly string[];             // a closed list of codes
export type AlertParam = number | string;
export interface AlertCondition { key: string; subjectId: string | null;
  params: Record<string, AlertParam>; code?: string /* default: the rule's code */ }
export interface AlertRuleContext { now: Date; tenantIds?: readonly string[]; databaseIds?: readonly string[];
  workerIds?: readonly string[]; queueOf?: (databaseId: string) => Promise<Queue> }
export interface AlertRule { code: string; severity: AlertSeverity; subjectKind: AlertSubjectKind;
  everySeconds: number; params: Record<string, AlertParamKind>;
  evaluate(ctx: AlertRuleContext): Promise<AlertCondition[]> }
export interface Alert { id: string; key: string; rule: string; severity: AlertSeverity; code: string;
  subjectKind: AlertSubjectKind; subjectId: string | null; params: Record<string, AlertParam>;
  firstSeenAt: string; lastSeenAt: string; resolvedAt: string | null; acknowledgedAt: string | null;
  acknowledgedBy: string | null; notifiedAt: string | null; title: string; body: string }
export interface AlertDeps { send?: typeof sendEmail; env?: Record<string, string | undefined> }
export function defineAlertRule(def: AlertRule): AlertRule;
export function raiseAlert(rule: AlertRule, condition: AlertCondition, opts: { now: Date }): Promise<{ alert: Alert; opened: boolean }>;
export function resolveAlert(key: string, opts: { now: Date }): Promise<boolean>;
export function evaluateRules(opts: { rules: readonly AlertRule[]; now: Date; tenantIds?: readonly string[];
  databaseIds?: readonly string[]; workerIds?: readonly string[]; includePlatform?: boolean; deps?: AlertDeps }): Promise<{ opened: number; updated: number; resolved: number; emailed: number }>;
export function acknowledgeAlert(id: string, staffId: string, opts: { now: Date }): Promise<Alert | null>;
export function alertText(code: string, params: Record<string, AlertParam>, lang?: string): { title: string; body: string };
export function alertEmails(env?: Record<string, string | undefined>): string[];
```

- One open alert per key (the unique index of 3.4): raising an open key updates `last_seen_at`
  and `params`; `evaluateRules` resolves the open alerts of each evaluated rule (column `rule`)
  whose key the rule did not return; an acknowledged alert stays open until resolved; a resolved
  and reopened condition is a new row. A rule that throws resolves nothing.
- **Restricted evaluation** (tests and seams): with `tenantIds`, a `tenant` rule reads and
  reconciles only alerts whose `subject_id` is one of them; with `databaseIds`, a `database`
  rule reads and reconciles only those databases; a rule of another subject kind is skipped
  under a restriction that does not name its kind; a `platform` rule is skipped under any
  restriction unless `includePlatform` is true. Unrestricted, every rule reconciles all its
  alerts (the product).
- Keys: `<code>` for a platform-wide condition, `<code>:<subject id>` otherwise.
- `raiseAlert` refuses (TypeError, nothing written) a parameter the rule did not declare, or
  one that does not fit its declared kind (`uuid`, `day` `YYYY-MM-DD`, `month` `YYYY-MM`, `time`
  ISO, `count` a non-negative integer, `number` finite, `databaseId` an id of the form of
  `platform.databases`, or one of a closed list of codes). Free text never fits.
- Text comes only from `fleet/locales/en.json` (`alerts.<code>.title`, `alerts.<code>.body`,
  `{{name}}` filled from `params`), resolved by `catalogText(catalogs, key, lang, values)`, a
  generic function exported from `packages/server/src/emails/text.ts` (and `@erp/server/emails`)
  of which `emailText` becomes a thin wrapper: one lookup routine for both. A code without text
  gets `alerts.unknown.title|body`, which name the code. Health reason texts are
  `reasons.<code>` in the same catalog. The server-side catalog is used because
  `packages/server-admin` may not import `@erp/i18n` (`.dependency-cruiser.cjs`) and `Alert`
  carries the resolved `title` and `body` (design 4.4). This changes the interface of design
  section 10 for part 19 (`admin:alerts.<code>.title|body`): `docs/ARCHITECTURE.md` says so
  (T11DS08).
- Email: for a newly opened `critical` or `warning` alert, once to each address of
  `ALERT_EMAILS` (read through `alertEmails(deps.env ?? process.env)`; comma separated, trimmed,
  lower case, distinct, implausible entries left out with a log line), as platform mail through
  `sendEmail` of `@erp/server/adapters`, never with a `tenantId` (so no `emails_sent` row), after
  the row is committed, with `idempotencyKey` `alert:<alert id>:<address index>`; the message is
  a generic `platformNoticeMessage(to, { title, body, link, linkLabel, reason })` added to
  `packages/server/src/emails` (it holds only its layout text; the alert words are passed in);
  the link is `<staffFallbackBaseUrl()>/alerts?id=<alert id>` (a deferred screen). `notified_at`
  is set when every address was sent; a failed send leaves it null and the next evaluation of
  the open alert tries again (the key keeps the provider from sending twice). Without
  `ALERT_EMAILS` nothing is sent, `notified_at` stays null and nothing fails.

## 6. Rules, isolation check, credits call (T11DS01, T11DS03b)

| Rule | Severity, subject | Every | Condition (key) | Params (kind) |
| --- | --- | --- | --- | --- |
| `tenant_bad` | warning, tenant | 900 s | an active tenant's snapshot with state `bad` (`tenant_bad:<tenant id>`) | `tenantId` uuid, `reason` (closed list of health reason codes, its first `bad` reason), `refreshedAt` time |
| `worker_down` | critical, database | 60 s | per tenant database and worker kind `worker`, `staff`: a heartbeat seen in the last 24 hours and none in the last 5 minutes (`worker_down:<database id>:<kind>`), `liveWorker` of `@erp/db/queue` (with `ids` from `workerIds` when given) | `databaseId` databaseId, `kind` (closed list `worker`, `staff`) |
| `jobs_failing` | warning, platform | 300 s | 20 or more open failures over all tenant databases, counted with `openCounts(tenantIds)` when restricted (`jobs_failing`) | `open` count |
| `isolation_defect` | critical, database | 300 s | for each database, the newest `isolation_checks` row that names it has a defect or an error for it (`isolation_defect:<database id>`) | `databaseId` databaseId, `defects` count, `checkId` uuid |
| `credits_pending` | info, platform | 3600 s | one of the last three complete months (the window of `pendingCreditMonths`) is computed and not applied 6 days after its end (`credits_pending:<YYYY-MM>`) | `month` month |

- The isolation check (`fleet/isolation.ts`): `runIsolationCheck(opts: { now: Date;
  databaseIds?: string[]; cursorPrefix?: string; probe?: typeof probeIsolation; deps?: AlertDeps })` takes the
  lease `<prefix>.isolation.running` (one statement; if another check holds it, it throws
  `IsolationRunningError`), runs `probeIsolation({ role: 'admin', databaseIds })` over every id
  of `platform.databases` (default), stores a database whose probe throws as `{ id, relations:
  0, defects: [], error: '<code>' }` (a defect), writes one row of `isolation_checks` (`ok`,
  `duration_ms`, `databases`), evaluates `isolation_defect` for those databases at once, and
  releases the lease. The hourly `isolationPart(deps?)` first checks that at least
  `ISOLATION_MIN_LEFT_MS` (6,000) are left, then claims the hour (`claimSlot`), then runs the
  check; the whole check is one unit (per-database units come with TS6's many databases). The
  probe's own guarantees (read-only transactions, local settings) are kept; nothing here sets a
  role setting or a tenant on a pooled connection.
- The staff procedure `isolation.run` (T11DS04) calls `runIsolationCheck` through a test seam
  (`setIsolationCheckForTests({ probe, databaseIds, cursorPrefix, deps } | null)` in `isolation.ts`, in
  the pattern of `setJobsQueueOpener`), so its tests never run the real probe on the shared
  database; `IsolationRunningError` answers `CONFLICT` `isolation_running`.
- The credits call (T11DS01): once a day (`<prefix>.credits` holds the day and the `resume` of
  `runMonthlyCredits`), `runMonthlyCredits(now, { budgetMs: left() - FLEET_STOP_MARGIN_MS,
  resume })` until it answers `done`, across ticks of that day.

## 7. Staff procedures (`packages/server-admin/src/procedures/fleet.ts`, T11DS04, T11DS04b)

Design 4.4, with feature `admin.core` (`adminProcedure`), the permission of the design table,
and these choices: `alerts.list` defaults to `state: 'open'`, orders critical, warning, info,
then `last_seen_at` desc and id, keyset `cursor`, `limit` 1 to 100 (default 50);
`isolation.checks` newest first with the same paging; `alerts.acknowledge` of a resolved alert
answers `CONFLICT` `alert_resolved`, of an acknowledged one the alert unchanged; `fleet.health`
reads its series with the same reading as `usage.daily` (shared, not copied); `fleet.overview`
counts active tenants only. The four reads go into `READ_ONLY_PROCEDURES`; `alerts.acknowledge`
(target `alert:<id>`) and `isolation.run` leave their `platform.staff_audit` row. T11DS04b:
`tenants.list` gains input `health?: 'ok' | 'watch' | 'bad'` and the optional summary field
`health: { state, reasons } | null`.

## 8. Test rules (every step)

- Read `docs/HOWTO.md`, "Write a test that runs beside the whole suite". Each file uses its own
  cursor prefix, its own tenants (the `tenantIds` seams), its own rule codes or database ids
  (`t11d_<suffix>`), a scratch queue for failures and heartbeats, and passes `parts` explicitly.
  Never a walk over every tenant of the shared database, never the product's `fleet.*` cursors.
- Configuration through deps and seams (`alertEmails(env)`, `AlertDeps.env`), never by writing
  `process.env`. Fake timers only where no database work runs, and `vi.useRealTimers()` in
  `afterEach`; time decisions through the injected `now` and `clock`.
- Each file deletes in `afterAll` the `alerts`, `isolation_checks` and `job_cursors` rows it
  wrote (by its keys, ids and prefix).
- Never plant objects in a `tenant*` schema of the shared database except in T11DS06, under the
  advisory lock of `packages/db/test/isolation-probe.test.ts`.
- Time: the gate's `pnpm verify` takes about 810 of its 1,000 s (812 s last measured). Each new test file stays under
  20 s and the track's new files under 90 s together (`node autobuild/steps/t11d-checks.mjs
  durations` reads the gate's `.tmp/verify/vitest.json`). Builders run the narrow commands of
  their brief (`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, the
  step's tests); the gate runs the full `pnpm verify`. Run it yourself at most once, at the end,
  in the background, if at all.
