# T11E contract: rollouts in waves and change sets

Written by the planning agent so that the steps of track T11E build against one set of names.
`docs/ARCHITECTURE.md` describes the code only after T11ES08; until then this file is the
contract. A step that must differ from it keeps the closest correct thing and writes the
difference under "Deviations" in its report and as a line in `docs/DECISIONS.md`. The design is
`docs/design/part-11.md` (2.9, 2.21, 2.23, 2.24, 3.5, 4.5, 5 T11E, 9, 10); decision 009 ("Bulk
rollout"); this file only settles what the design leaves open. Section 9 holds the test rules
every step follows.

**Existing code first** (owner, 15 December 2026; `autobuild/RULES.md` builder rules 14 and 15):
extend what main has, never a second copy. `applyUpgrade`, `upgradeCurrentOf`,
`workflowsActiveOfTenant` (`packages/server-admin/src/config/upgrade.ts`), `planUpgrade`
(`@erp/config`), the template store (`config/template-store.ts`), the tenant store's
`listVersions`, `getPublished`, `rollback` (`@erp/config/server`), the fleet's claims and frame
(`fleet/cursors.ts`, `fleet/tick.ts`: `FLEET_STOP_MARGIN_MS`, `fleetErrorCode`, `startFleetTicks`,
`withFleetTicks`), its `mapLimit` (private in `fleet/health.ts` today: export it, do not copy it),
the alert engine (`fleet/alerts.ts`: `defineAlertRule`, `raiseAlert`, `evaluateRules`), the
fleet catalog (`fleet/locales/en.json`, `fleet/text.ts`), `jobsQueueOf`
(`procedures/jobs.ts`), the meter `api_errors` in `platform.usage_daily`, the staff audit of the
app (`audit.ts`) and the store connection of `procedures/templates.ts` (`storeConn`, `inStore`).

## 1. Tables (`packages/db/migrations/platform/1115_rollouts.sql`, T11ES01)

Exactly design 3.5, additive, one file, one transaction; `erp_admin` keeps the verbs the default
privileges of `0001` give it (as `1110_fleet_health.sql`). Two additions, both indexes on the new
tables (allowed in the same file):

- `create unique index rollouts_open_template_idx on platform.rollouts (template_id) where state
  in ('planning','ready','running','paused')`: one open rollout per template, also when two
  `rollouts.create` calls race (the loser gets `CONFLICT` `rollout_open`).
- `create index rollouts_created_idx on platform.rollouts (created_at desc, id desc)` for the list.

`platform.rollout_targets` names a tenant (`tenant_id`, no foreign key: history outlives the
tenant), so it gets one line in `RESTORE_OUTSIDE` of `packages/server-admin/src/restore/outside.ts`
(treatment `keep`: what a rollout applied is history a tenant restore does not rewind). The other
three tables name no tenant. No tenant table, so `TENANT_TABLES` (design part 38) is unchanged.
No staff permission is added (rollouts use `upgrades.run`; change sets `templates.read` and
`templates.write`), so no `12xx` migration. No online step: the tables are new and empty.

## 2. Words, states and the cursor

```ts
export type RolloutState = 'planning' | 'ready' | 'empty' | 'running' | 'paused' | 'done' | 'cancelled';
export type TargetState = 'pending' | 'planned' | 'blocked' | 'skipped' | 'applying' | 'applied' | 'failed' | 'rolled_back';
export const OPEN_ROLLOUT_STATES = ['planning', 'ready', 'running', 'paused'] as const;
export type GateReason = 'wave_failures' | 'job_failures' | 'errors';
export interface RolloutSelector { planKeys?: string[]; regions?: string[]; tenantIds?: string[]; excludeTenantIds?: string[] }
```

`platform.rollouts.cursor` (jsonb, never shown to staff) holds, all fields optional:

```ts
interface RolloutCursor {
  plan?: { after: string | null };   // planning: the last tenant id looked at (keyset by id)
  holder?: string | null;            // the lease holder (a newId() per tick), beside lease_until
  actor?: string;                    // staff id applies and rollbacks run as: who started or last resumed
  waves?: Record<string, {           // per wave number
    doneAt: string;                  // ISO; the wave's last target left `planned`/`applying`
    gate?: { ok: boolean; reasons: GateReason[]; at: string; unchecked?: 'job_failures'[];
             overriddenBy?: string }; // staff id that resumed a gate pause
  }>;
}
```

The state machine (design 4.5; every staff change is one `update … where id = $1 and state =
<from> returning`, so a race has one winner; the rest answer the `CONFLICT` code):

| From | Event | To | Else |
| --- | --- | --- | --- |
| `planning` | the tick finished planning, at least one `planned` target | `ready` (`planned_at`) | |
| `planning` | the tick finished planning, no `planned` target | `empty` (`planned_at`, `finished_at`) | |
| `ready` | `rollouts.start` | `running` (`started_at`, `current_wave` = lowest wave with a target, `cursor.actor`) | `not_ready` |
| `running` | `rollouts.pause` | `paused` (`pause_reason` = the staff's reason cut to 200, or `staff`) | `not_running` |
| `running` | the gate fails | `paused` (`pause_reason` = first failing of `wave_failures`, `job_failures`, `errors`) and `rollout_paused` raised | |
| `paused` | `rollouts.resume` | `running` (`pause_reason` null, `cursor.actor`; after a gate pause the gate of that wave gets `overriddenBy` and the rollout goes on to the next wave) | `not_paused` |
| `running` | the gate of the last wave passes | `done` (`finished_at`) | |
| any open | `rollouts.cancel` | `cancelled` (`finished_at`); `planned` targets stay `planned` as history | `not_open` |

A rollout cannot be edited after creation (cancel and create another).

## 3. Creating and planning (`packages/server-admin/src/fleet/rollouts/plan.ts`, T11ES01)

T11ES01 builds these functions and tests them by calling them directly; T11ES01b runs
`planRolloutPage` from the tick under the rollout's lease (section 5).

`createRollout(input, actor: Actor): Promise<Rollout>`: checks, in this order, the inputs'
ranges (`waveSizes` 1 to 10 integers each 1 to 100,000; `observeMinutes` 0 to 1,440;
`maxFailures` ≥ 0; `errorThreshold` ≥ 1; `note` ≤ 500 characters; each selector list ≤ 1,000
entries, ids UUIDs, plan keys and regions as `platform.plans.key` / region text) → `ValidationError`
with paths; the version is a **published** row of `platform.template_versions` (else
`ValidationError` `version` `unknown_template_version`); then inserts the row in state `planning`
with `created_by = actor.staffId` (a unique violation of `rollouts_open_template_idx` becomes
`ConfigConflictError('rollout_open')`). Defaults: wave sizes `{10,50,250}`, watch 30 minutes, 0
failures, error threshold 5 (columns' defaults).

`planRolloutPage(rolloutId, opts: { now: Date; holder: string | null; left(): number; pageSize?: number }):
Promise<{ planned: number; blocked: number; skipped: number; finished: boolean }>`: one page per
call (the tick calls it under the lease with its holder; T11ES01's tests call it with `holder:
null` on a rollout nobody leases):

1. **Candidates**: up to `ROLLOUT_PLAN_PAGE` (50) active tenants (`platform.tenants.status =
   'active'`) after `cursor.plan.after`, by id, matching the selector (`plan_key = any(planKeys)`,
   `region = any(regions)`, `id = any(tenantIds)`, `id <> all(excludeTenantIds)`, each only when
   given; `opts.pageSize` replaces the 50 for tests), and either without a `platform.tenant_health` row or whose `pins` name the template at
   a version lower than the target (`jsonb_array_elements(pins)`). One SQL statement on the
   platform database (no join with any tenant schema).
2. **Confirm and plan** each candidate, `ROLLOUT_CONCURRENCY` (4) at a time with the shared
   `mapLimit`: `planTenantUpgrade(tenantId, target)` (new, in `config/upgrade.ts`, the read half
   of `applyUpgrade`'s `upgradeOne`, shared by both and by `upgrades.plan`'s `planOne`, never a
   copy). It returns `{ current, version, hasDraft, plan, workflowIssues }` (the tenant's current
   stack, its published version, whether a draft is open, `planUpgrade`'s plan and the
   `workflowUpgradeIssues` of that plan) and **writes nothing to the tenant**; each caller composes
   its own result, so the answer of `upgrades.plan` stays byte-identical. Outcome per candidate:
   - **no row at all** when the published configuration does not pin the template (or there is
     none): a rollout of X never records a tenant not pinned to X (design 5); only the cursor moves;
   - `skipped` (`error_code` `at_target`): the tenant pins the template at or above the target
     version (a stale snapshot), or `not_active` (closed since the candidate query);
   - `blocked` (`issues`: the `ConfigIssue[]` of `planUpgrade` plus `workflowUpgradeIssues`, the
     same checks `applyUpgrade` runs; or `error_code` and `issues` of a known refusal such as
     `stale_base`): never applied;
   - `planned`: `from_version` (the pinned version), `summary` (`{ added, changed, removed, kept,
     merged }` counts of the plan's items), `planned_at`; and `wave = 0` when
     `tenant_runtime(id).features` holds `staff` (`STAFF_FEATURE`, tenant number one), else null.
   An unexpected error of one tenant makes it `blocked` with `error_code` (`fleetErrorCode`) and
   no message from tenant data; the page goes on. Rows are written with `insert … on conflict
   (rollout_id, tenant_id) do nothing`.
3. Move `cursor.plan.after` to the **highest candidate id such that it and every earlier candidate
   of the page have their outcome written** (no row, `skipped`, `blocked` or `planned`): `mapLimit`
   plans four at a time and a page can be cut off, so a candidate whose outcome is not written is
   never stepped over. One statement that also checks `cursor->>'holder' is not distinct from
   $holder` (a holder that lost its lease writes nothing).
4. When a page finds no candidate: **assign waves** to the `planned` targets with `wave is null`
   in tenant id order, in one statement: the first `wave_sizes[0]` get wave 1, the next
   `wave_sizes[1]` wave 2, …, the rest wave `wave_sizes.length + 1` (an empty wave has no
   number in use); then `ready`, or `empty` without a `planned` target; `finished: true`.

**Tenant number one**: `STAFF_FEATURE` is exported from `packages/server/src/index.ts` (one added
line; `@erp/server-admin` cannot import `packages/server/src/middleware/workspace.ts` directly).

## 4. Gate and alert (`gate.ts`, T11ES02a); applying and control (`waves.ts`, `control.ts`, T11ES02); rollback (T11ES02b)

**Applying** a `running` rollout, under its lease, one batch per unit while time is left:
re-read the rollout (still `running`, else stop: a pause or cancel takes effect before the next
batch, a batch in flight finishes); take up to `ROLLOUT_CONCURRENCY` (4) `planned` targets of
`current_wave` by tenant id and mark them `applying` in one statement; for each, with `mapLimit`:
`applyUpgrade([tenantId], { templateId, version: target_version }, actor)` (`actor` = `{ userId:
null, staffId: cursor.actor ?? created_by, requestId: 'rollout:<id>' }`; §10.7 unchanged, one
tenant per call). `ok` → `applied` with `config_version` (the new version), `applied_at = now`,
`errors_at_apply` (the tenant's `api_errors` of `day(now)` in `platform.usage_daily`, 0 without
a row). Not `ok` → **recheck** (below); if the recheck finds no upgrade → `failed` with
`error_code` (the outcome's code) and `error_message` (cut to 500 characters).

**Recheck** (the second guard against applying twice; the first is the lease): read the tenant's
configuration versions (`listVersions`) and published pins: the target counts as `applied` when a
version of `source = 'upgrade'` pins the template at `target_version` **and its `createdAt` is at or
after the target's `planned_at`** (an older such version, for example one rolled back to before
planning, does not count; the newest qualifying one is the `config_version`), or when the published
pins name the template at `target_version` or later (the published version is the
`config_version`); `applied_at = now`, `errors_at_apply` read now. Run before anything else for every `applying` target found when the
lease was taken (a cut-off tick or a dead process left it), and after an outcome `CONFLICT`
(another writer moved the version: `commitVersion` refuses a stale `expectedVersion`, so two
writers never both upgrade). An `applying` target without an upgrade goes back to `planned`.
Rollouts that are `paused` or `cancelled` but still hold `applying` targets are leased by the tick
**for the recheck only** (nothing new is applied for them).

**Wave end**: when the current wave has no `planned` or `applying` target, set `wave_done_at =
now` and `cursor.waves[n].doneAt`. **Gate** (`gate.ts`, `gateOf(rollout, wave, now, deps)`,
pure reads): due when `now ≥ wave_done_at + observe_minutes`; reasons, all evaluated and listed:
- `wave_failures`: `failed` targets of the wave > `max_failures`;
- `job_failures`: an `applied` target of the wave has an open `jobs.failures` row with
  `failed_at > applied_at` (grouped by `platform.tenants.database_id`, one query per database
  through `queueOf(databaseId)` = `jobsQueueOf`, seam; new
  `failures.openCountsSince(since: ReadonlyMap<string, Date>): Promise<Map<string, number>>` on the
  queue of `packages/db/src/queue.ts`, one grouped statement, added beside `openCounts`, never
  replacing it; without a configured dispatch URL the reason is not checked and the gate records
  `unchecked: ['job_failures']`);
- `errors`: for an `applied` target, the sum of its `api_errors` from `day(applied_at)` to
  `day(now)` minus `errors_at_apply` is ≥ `error_threshold`.
No reason: the gate is stored `ok`, `current_wave` moves to the next wave with targets, or the
rollout is `done` after the last. Any reason: stored, state `paused` with `pause_reason`, and
`raiseAlert(ROLLOUT_PAUSED_RULE, …)`. `gateOf` returns `{ due, ok, reasons, unchecked }` and
writes nothing; storing the result, moving the wave and pausing are T11ES02's (`waves.ts`).

**Alert rule** `rollout_paused` (`ROLLOUT_PAUSED_RULE`, `defineAlertRule`): severity
`warning`, subject kind `rollout`, `everySeconds` 60, key `rollout_paused:<rollout id>`, params
`{ rolloutId: 'uuid', reason: ['wave_failures','job_failures','errors'], wave: 'count' }`;
`evaluate` returns every `paused` rollout whose `pause_reason` is one of the three codes, so the
alert resolves itself after a resume or a cancel. When `AlertRuleContext.rolloutIds` is given the
rule returns only those rollouts; `EvaluateRulesOptions` and `AlertRuleContext` gain
`rolloutIds?: readonly string[]`, and `scopeOf` in `fleet/alerts.ts` gains a `rollout` case (a
restricted evaluation reconciles only the alerts of those rollouts), additions only, so a test
never reconciles another file's alerts. Title and body in `fleet/locales/en.json`
(`alerts.rollout_paused`), plain language, parameters only. The rollout tick evaluates it once
per minute (`claimSlot('<prefix>.rule.rollout_paused', ruleSlot(now, 60))` then `evaluateRules`,
passing the tick's `rolloutIds` when given);
`FLEET_RULES` and `defaultFleetParts` of T11D stay as they are.

**Control** (`control.ts`): `startRollout`, `pauseRollout(id, actor, reason?)`, `resumeRollout`,
`cancelRollout`, each the one-statement transition of section 2, throwing
`ConfigConflictError(<code>)` for the wrong state and a not-found error for an unknown id.

**Rollback** (`control.ts`, T11ES02b): `rollbackRollout(id, actor, { wave?, tenantIds? })`:
refused with `ConfigConflictError('rollout_running')` while `running` (pause first). It **claims
before it writes**, in one statement: `update platform.rollouts set lease_until = now() + interval
'120 seconds', cursor = jsonb_set(cursor, '{holder}', $holder) where id = $1 and state in
('paused','done','cancelled') and (lease_until is null or lease_until < now()) returning …`. When
it claims nothing it reads the rollout again: unknown → not found; `running` →
`ConfigConflictError('rollout_running')`; a lease still held (by the tick's recheck or another
rollback) → `ConfigConflictError('rollout_busy')`; any other state (`planning`, `ready`, `empty`:
nothing applied) → `{ rolledBack: 0, refused: [], left: 0 }`. It releases the lease at the end
(only its holder, also after a throw); so two rollbacks at
once never roll one tenant back twice. Under the lease it
takes up to `ROLLBACK_MAX` (100) `applied` targets matching the filter, by tenant id, 4 at a time,
each through `rollbackUpgrade(tenantId, actor, { expectVersion: config_version })` (new in
`config/upgrade.ts`, the body of today's `upgrades.rollback` handler moved there and shared with
it: newest version must be `source = 'upgrade'` and, when `expectVersion` is given, equal to
it, else refused `not_upgraded`; the workflow check of T08ES18b; the tenant store's `rollback`
to `version - 1`). Success → target `rolled_back`; a refusal → `{ tenantId, code }` (`not_upgraded`,
`not_provisioned`, `workflow_issues`, or the error's known code), target unchanged. Returns
`{ rolledBack, refused, left }` (`left`: applied targets still matching the filter, so staff call
again; an addition to design 4.5's output).

## 5. The tick (`fleet/rollouts/tick.ts`, T11ES01b frame, lease and planning; T11ES02 applying)

```ts
export interface RolloutTickOptions {
  budgetMs: number;
  now?: Date;                         // default new Date(); every "is it due" and lease decision uses it
  clock?: () => number;               // default performance.now
  cursorPrefix?: string;              // default 'rollouts' (the rule slot cursor)
  rolloutIds?: readonly string[];     // seam: only these rollouts (tests, the KF3 harness)
  deps?: { queueOf?: (databaseId: string) => Promise<Queue>; apply?: typeof applyUpgrade; alert?: AlertDeps };
}
export interface RolloutTickSummary {
  rollouts: Record<string, { state: RolloutState; planned: number; applied: number; failed: number; gate?: 'ok' | GateReason }>;
  stoppedEarly: boolean; elapsedMs: number; errors: string[]; // codes only
}
export async function runRolloutTick(options: RolloutTickOptions): Promise<RolloutTickSummary>;
export const ROLLOUT_CRON_BUDGET_MS = 8_000;   // most the admin cron route gives it
export const ROLLOUT_WORKER_EVERY_MS = 30_000; export const ROLLOUT_WORKER_BUDGET_MS = 20_000;
export const ROLLOUT_MIN_LEFT_MS = 5_000;      // no planning page or apply batch starts with less left
export const ROLLOUT_PLAN_PAGE = 50; export const ROLLOUT_CONCURRENCY = 4; export const ROLLBACK_MAX = 100;
```

Order: the rule slot (section 4, from T11ES02 on); then each rollout in state `planning` or
`running`, or `paused`/`cancelled` with an `applying` target (recheck only, section 4) (and
`rolloutIds` when given), oldest `created_at` first, while `left() ≥ ROLLOUT_MIN_LEFT_MS`:
**lease** it in one statement (`update platform.rollouts set lease_until = $now + interval
'<budgetMs + 60 s>', cursor = jsonb_set(cursor, '{holder}', $holder) where id = $1 and state =
any(…) and (lease_until is null or lease_until < $now) returning …`), do its units (planning
pages, or recheck, apply batches, wave end and gate), release the lease (only by its holder). A
lease that is taken is skipped, never waited for. A unit that throws is reported by a code
(`fleetErrorCode`, `throttledReport` as `runFleetTick` does), the lease is released, the tick goes
on with the next rollout. No session advisory lock; no tenant set on a pooled connection.

**Callers** (T11ES01b): the admin cron route of `packages/server-admin/src/app.ts` runs it after
the fleet tick with `min(what is left of CRON_BUDGET_MS since the request started,
ROLLOUT_CRON_BUDGET_MS)` (a `rolloutTick` dep like `fleetTick`, `false` runs none; the answer adds
`rollouts: RolloutTickSummary | null`). The cron route does **not** read `FLEET_TICKS`, as it does
not for the fleet tick today (with no rollout in a database the tick is one query and a rule
slot). The staff worker (`apps/admin/server/worker.ts`) starts a **second** loop with the existing
`startFleetTicks({ tick: (o) => runRolloutTick(o), everyMs: ROLLOUT_WORKER_EVERY_MS, budgetMs:
ROLLOUT_WORKER_BUDGET_MS })` (its `tick` type widened to any budgeted tick; no second timer
implementation), both loops off under `FLEET_TICKS=off` (set in `.env.e2e`), and
`withFleetTicks(worker, ticks)` widened to take a list of loops (or null), so one stop handle stops
the worker and both loops. Exported from `packages/server-admin/src/index.ts`.

## 6. Change sets (`packages/server-admin/src/config/change-sets.ts`, T11ES03)

- `createChangeSet(actor, { name, ops })`: `name` 1 to 200 characters; `ops` 1 to 200, each
  parsed by `schemas.draftOpSchema` of `@erp/api-contract` **before anything is stored** (a bad op:
  `ValidationError` path `ops.<i>`, nothing written); stored as parsed.
- `getChangeSet(id)` (with its `runs`), `listChangeSets({ cursor?, limit? })` (keyset
  `(created_at desc, id desc)`, limit 1 to 100, default 50).
- `previewChangeSet(id, templateIds)` (1 to 50 ids): per template, reading only: the newest
  published document (none: `ok: false`, issue `templateId` `no_published_version`), `draftOpen`,
  the ops applied with `applyOps` to a copy of it (`ConfigFormatError` → its issues), then the
  issues the template store gives a draft (export the store's own issue function from
  `template-store.ts`, never a copy), and `counts` `{ added, changed, removed }` by object id
  (changed: same id, different `rev` or body). `ok` = no issue. Nothing is written.
- `applyChangeSet(id, templateIds, actor)` (1 to 50): per template, one transaction on
  `authDb('admin')` through the store connection of `procedures/templates.ts` (moved to a shared
  module, e.g. `config/store-conn.ts`, and imported by both): lock the template row; a run
  `applied` already there → result `skipped` `already_applied` (row kept); an open draft →
  `skipped` `draft_open` (run row upserted); else `saveTemplateDraft` then
  `publishTemplateVersion` (both on the same transaction, so a failure leaves **no draft**) and the
  run `applied` with `version`. A failure rolls the transaction back, then the run is upserted
  `failed` with `code` and `issues`. An unknown template: `failed` `not_found`, no run row (the
  foreign key). Results in the order given.

## 7. Staff procedures (`procedures/rollouts.ts`, `procedures/change-sets.ts`, T11ES04)

Design 4.5's fourteen procedures, groups `rollouts` and `changeSets` in `adminContract`,
`adminProcedure(<permission>)` (feature `admin.core`; no feature key is added), inputs and outputs
as the table with these choices: `Rollout` is the row of 3.5 in camelCase without `cursor` and
`lease_until`, times ISO UTC strings; `rollouts.targets` items carry `name` and `subdomain` from
`platform.tenants` as `string | null` (a deleted tenant's history row); `rollouts.rollback` adds
`left`; `rollouts.list` keyset `(created_at desc, id desc)`, `rollouts.targets` keyset by tenant
id with `state` and `wave` filters, `changeSets.list` as section 6; `limit` 1 to 100 default 50;
a malformed id or cursor `VALIDATION` before any lookup; an unknown rollout or change set
`NOT_FOUND`; `ConfigConflictError` → `CONFLICT` with its reason; `ValidationError` →
`VALIDATION`. Reads in `READ_ONLY_PROCEDURES`: `rollouts.list`, `rollouts.get`,
`rollouts.targets`, `changeSets.list`, `changeSets.get`, `changeSets.preview`; the eight others
leave their `platform.staff_audit` row with target `rollout:<id>` or `changeSet:<id>`:
`targetOf` in `packages/server-admin/src/audit.ts` checks `rolloutId` and `changeSetId` first
(before `tenantId`, `templateId`, `tenantIds`), and the two create handlers record the target of
the new row (`context.audit.record(conn, { target: 'rollout:<new id>' })`, likewise
`changeSet:<new id>`).

## 8. KF3 (`tools/kpi/rollout.mjs`, `pnpm kpi:rollout`, suite `kpi:rollout`, T11ES05b)

Seeds 1,000 tenants on one template of the KPI's own in `erp_perf` (an option of
`tools/perf/fleet-seed.ts`, never a second seed: today the seed pins every fleet tenant to `crm`
and writes `tenant_health.pins` as `'[]'`; the option pins the tenants, their copied configuration
**and** their health snapshots to the KPI's template, so the pins pre-filter really works; one of
them with the feature `staff`), publishes a newer version, creates a rollout (`observeMinutes` 0, default sizes), runs `runRolloutTick` with a
harness (`tools/perf/rollout-run.ts`, like `fleet-tick-run.ts`) until it stops, with one **real**
failure planted in wave 2 (a tenant whose configuration changes after planning so that applying
fails; not a seam), then resumes and runs to `done`. Passes when: 0 targets lost (every `planned`
target ends `applied` or `failed`, and only the planted one `failed`), 0 applied twice (each tenant
has exactly one configuration version of source `upgrade` to the target), the rollout was `paused`
with `wave_failures` after wave 2 and no target of wave 3 was applied before the resume; the
duration is recorded. Wall time target: at most about 600 s. Writes `KF3` to `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`; cleans
`erp_perf` as `kpi:fleet` does.

## 9. Test rules (every step)

- Read `docs/HOWTO.md`, "Write a test that runs beside the whole suite". Each file makes **one**
  set of its own templates (`createTemplate` and publish through the store, never the shared `crm`
  template) and its own tenants pinned to them, **once, in `beforeAll`**, passes `rolloutIds` to
  every tick and evaluation and a `cursorPrefix` of its own (`t11e_<suffix>`), restricts every
  rollout with selector `tenantIds` to its own tenants, and deletes in `afterAll` what it wrote
  (rollouts, targets, change sets, runs, alerts of its rollouts, cursors, tenants). Never a tick,
  a planning pass or an alert evaluation over every rollout or tenant of the shared database.
- **Every test that calls the admin cron route** (`createAdminApp`, `adminTestApp`, `staffApp`
  followed by a request to `/api/internal/cron`) passes `rolloutTick` (`false`, a fake, or
  `runRolloutTick` restricted by `rolloutIds`), so no test runs a real tick over the shared
  database.
- Time decisions through the injected `now` and `clock`, never fake timers around database work.
- **Verify budget.** `pnpm verify` took 975 s of its 1,000 s on this branch with main merged,
  before any T11E code (measured by the track session, 18 December 2026: exit 0, vitest 970.9 s,
  1,064 files, 4 CPUs): 25 s of headroom. Owner rule (18 December): a gate that times out is run
  again once; the track is never held or paused for it and no limit is raised. The track keeps what it adds to verify small and measured: each new non-slow
  test file costs under 20 s of its own when run alone, and all of the track's new non-slow files
  together run in under 45 s of wall time (`node autobuild/steps/t11e-checks.mjs durations` runs
  them for real and times them). Scenarios with many tenants or several processes (two ticks at
  once, a cut-off tick, rollback scenarios, the end-to-end run) go into `*.slow.test.ts` files,
  which verify leaves out and the step's own checks run with `ERP_SLOW_TESTS=1`.
- Builders run the narrow commands of their brief (`node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check`, the step's tests); the gate runs the full `pnpm verify`.
- Every choice a builder makes that this file does not settle gets one line at the end of
  `docs/DECISIONS.md`, starting `- <step id>:`.
