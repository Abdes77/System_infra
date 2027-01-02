// Rollouts in waves (track T11E, docs/design/part-11.md 2.23, decision 009): creating a rollout of
// a published template version and planning its targets page by page
// (autobuild/steps/T11E-contract.md sections 2 and 3).
//
// `createRollout` checks the inputs and inserts the rollout in state `planning`; one open rollout
// per template (`rollouts_open_waves_idx`, so two creations that race have one winner; the one-off
// rollouts of `upgrades.apply`, `one-off.ts`, do not count).
// `planRolloutPage` plans one page of candidates: active tenants matching the selector, by id after
// `cursor.plan.after`, pre-filtered by the pins of their health snapshot (a tenant without one is
// read directly). Each is confirmed and planned from its own published configuration with
// `planTenantUpgrade`, the read half `applyUpgrade` and `upgrades.plan` share, four at a time
// through the fleet's `mapLimit`; nothing is written to the tenant. A tenant that does not pin the
// template gets no row. The outcomes and the cursor are written in one statement that checks the
// lease holder; a page that finds no candidate assigns the waves (tenant number one, the tenant
// with the feature `staff`, has wave 0) and ends the planning `ready`, or `empty`.
//
// A candidate of a database this process does not reach (T12H) is passed by without a row, and
// `cursor.plan.left` keeps the database. The planning does not end while there is one: after the last
// candidate the rollout stays `planning`, and once such a database is reached the candidates without a
// row are gone through again from the first.
import {
  type ChangeItem,
  ConfigConflictError,
  type ConfigConflictReason,
  ConfigFormatError,
  type ConfigLayer,
} from '@erp/config';
import { getPublished } from '@erp/config/server';
import {
  type Actor,
  authDb,
  getTenantDb,
  platformApi,
  TenantReachOffError,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { STAFF_FEATURE } from '@erp/server';
import { planTenantUpgrade, type TenantUpgradePlan, withNotices } from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { mapLimit } from '../health.ts';
import { fleetErrorCode } from '../tick.ts';
import { type LeftOut, type ReachOf, unreachedOf } from '../unreached.ts';

// ---- words, states and the cursor (contract section 2) ----

export type RolloutState =
  | 'planning'
  | 'ready'
  | 'empty'
  | 'running'
  | 'paused'
  | 'done'
  | 'cancelled';
export type TargetState =
  | 'pending'
  | 'planned'
  | 'blocked'
  | 'skipped'
  | 'applying'
  | 'applied'
  | 'failed'
  | 'rolled_back';
export const OPEN_ROLLOUT_STATES = ['planning', 'ready', 'running', 'paused'] as const;
export type GateReason = 'wave_failures' | 'job_failures' | 'errors';
export interface RolloutSelector {
  planKeys?: string[];
  regions?: string[];
  tenantIds?: string[];
  excludeTenantIds?: string[];
}

/** `platform.rollouts.cursor`: the rollout's working state, never shown to staff. */
export interface RolloutCursor {
  /**
   * Planning: the last tenant id looked at (keyset by id), and the databases whose candidates were
   * passed by because this process did not reach them (absent: none).
   */
  plan?: { after: string | null; left?: string[] };
  /** The lease holder (a `newId()` per tick), beside `lease_until`. */
  holder?: string | null;
  /** The staff id applies run as: who started or last resumed. */
  actor?: string;
  /** Of a one-off rollout, until 10 minutes after its end: the hash of what its request asked. */
  asked?: string;
  waves?: Record<
    string,
    {
      doneAt: string;
      gate?: {
        ok: boolean;
        reasons: GateReason[];
        at: string;
        unchecked?: 'job_failures'[];
        overriddenBy?: string;
      };
    }
  >;
}

/** A row of `platform.rollouts` without `cursor` and `lease_until`; times ISO UTC. */
export interface Rollout {
  id: string;
  templateId: string;
  targetVersion: number;
  state: RolloutState;
  selector: RolloutSelector;
  waveSizes: number[];
  observeMinutes: number;
  maxFailures: number;
  errorThreshold: number;
  currentWave: number | null;
  waveDoneAt: string | null;
  pauseReason: string | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
  plannedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** The rollout of one call of `upgrades.apply` (`one-off.ts`); absent for one in waves. */
  oneOff?: true;
}

/** Candidates per planning page. */
export const ROLLOUT_PLAN_PAGE = 50;
/**
 * The pause reason when the person the rollout runs for is no longer staff, or may not run upgrades any
 * more: nothing is written in their name. Whoever resumes it is the person from then on.
 */
export const STARTER_GONE = 'starter_gone';

/** Tenants planned or applied at once. */
export const ROLLOUT_CONCURRENCY = 4;

/** The reasons a rollout refuses a change, carried by `ConfigConflictError`. */
export type RolloutConflictReason =
  | 'rollout_open'
  | 'not_ready'
  | 'not_running'
  | 'not_paused'
  | 'not_open'
  | 'rollout_running'
  | 'rollout_busy';

/** The `ConfigConflictError` a rollout refuses with; staff procedures answer `CONFLICT`. */
export const rolloutConflict = (reason: RolloutConflictReason): ConfigConflictError =>
  new ConfigConflictError(reason as unknown as ConfigConflictReason, `rollout conflict: ${reason}`);

/** An unknown rollout id. */
export class RolloutNotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(readonly rolloutId: string) {
    super('rollout not found');
    this.name = 'RolloutNotFoundError';
  }
}

// ---- reading a rollout ----

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const iso = (column: string): string =>
  `to_char(${column} at time zone 'UTC', ${ISO}) as ${column}`;

/** The columns `rolloutOf` reads, for `select … from platform.rollouts` and `returning`. */
export const ROLLOUT_COLUMNS = `id::text as id, template_id::text as template_id, target_version,
  state, selector, wave_sizes, observe_minutes, max_failures, error_threshold, current_wave,
  ${iso('wave_done_at')}, pause_reason, note, created_by::text as created_by, ${iso('created_at')},
  ${iso('planned_at')}, ${iso('started_at')}, ${iso('finished_at')}, one_off`;

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const text = (value: unknown): string | null => (value == null ? null : String(value));
const int = (value: unknown): number | null => (value == null ? null : Number(value));

/** A row read with `ROLLOUT_COLUMNS` as a `Rollout`. */
export function rolloutOf(r: Record<string, unknown>): Rollout {
  return {
    id: String(r.id),
    templateId: String(r.template_id),
    targetVersion: Number(r.target_version),
    state: String(r.state) as RolloutState,
    selector: (json(r.selector) ?? {}) as RolloutSelector,
    waveSizes: ((json(r.wave_sizes) as unknown[] | null) ?? []).map(Number),
    observeMinutes: Number(r.observe_minutes),
    maxFailures: Number(r.max_failures),
    errorThreshold: Number(r.error_threshold),
    currentWave: int(r.current_wave),
    waveDoneAt: text(r.wave_done_at),
    pauseReason: text(r.pause_reason),
    note: text(r.note),
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
    plannedAt: text(r.planned_at),
    startedAt: text(r.started_at),
    finishedAt: text(r.finished_at),
    ...(r.one_off === true ? { oneOff: true as const } : {}),
  };
}

// ---- creating (contract section 3) ----

export interface CreateRolloutInput {
  templateId: string;
  /** The published template version to roll out. */
  version: number;
  selector?: RolloutSelector;
  /** 1 to 10 sizes, each 1 to 100,000; default `{10,50,250}`. */
  waveSizes?: number[];
  /** 0 to 1,440; default 30. */
  observeMinutes?: number;
  /** At least 0; default 0. */
  maxFailures?: number;
  /** At least 1; default 5. */
  errorThreshold?: number;
  /** At most 500 characters. */
  note?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INT_MAX = 2_147_483_647;
export const ROLLOUT_WAVES_MAX = 10;
export const ROLLOUT_WAVE_SIZE_MAX = 100_000;
export const ROLLOUT_NOTE_MAX = 500;
export const ROLLOUT_SELECTOR_MAX = 1_000;
const SELECTOR_TEXT_MAX = 100;
const SELECTOR_KEYS = ['planKeys', 'regions', 'tenantIds', 'excludeTenantIds'] as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isIntIn = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** The issues of the inputs' ranges, with their paths; the selector as it is stored. */
function checkInput(input: CreateRolloutInput): {
  issues: { path: string; code: string }[];
  selector: RolloutSelector;
} {
  const issues: { path: string; code: string }[] = [];
  const bad = (path: string, code = 'out_of_range') => issues.push({ path, code });
  if (!isPlainObject(input)) return { issues: [{ path: '', code: 'invalid_shape' }], selector: {} };
  if (typeof input.templateId !== 'string' || !UUID.test(input.templateId)) {
    bad('templateId', 'invalid_shape');
  }
  if (!isIntIn(input.version, 1, INT_MAX)) bad('version', 'invalid_shape');
  if (input.waveSizes !== undefined) {
    const sizes = input.waveSizes;
    if (!Array.isArray(sizes) || sizes.length < 1 || sizes.length > ROLLOUT_WAVES_MAX) {
      bad('waveSizes');
    } else {
      sizes.forEach((size, i) => {
        if (!isIntIn(size, 1, ROLLOUT_WAVE_SIZE_MAX)) bad(`waveSizes.${i}`);
      });
    }
  }
  if (input.observeMinutes !== undefined && !isIntIn(input.observeMinutes, 0, 1_440)) {
    bad('observeMinutes');
  }
  if (input.maxFailures !== undefined && !isIntIn(input.maxFailures, 0, INT_MAX)) {
    bad('maxFailures');
  }
  if (input.errorThreshold !== undefined && !isIntIn(input.errorThreshold, 1, INT_MAX)) {
    bad('errorThreshold');
  }
  if (input.note !== undefined && input.note !== null) {
    if (typeof input.note !== 'string') bad('note', 'invalid_shape');
    else if (input.note.length > ROLLOUT_NOTE_MAX) bad('note');
  }
  const selector: RolloutSelector = {};
  if (input.selector !== undefined) {
    if (!isPlainObject(input.selector)) {
      bad('selector', 'invalid_shape');
    } else {
      for (const key of Object.keys(input.selector)) {
        if (!(SELECTOR_KEYS as readonly string[]).includes(key))
          bad(`selector.${key}`, 'invalid_shape');
      }
      for (const key of SELECTOR_KEYS) {
        const list = input.selector[key];
        if (list === undefined) continue;
        if (!Array.isArray(list)) {
          bad(`selector.${key}`, 'invalid_shape');
          continue;
        }
        if (list.length > ROLLOUT_SELECTOR_MAX) {
          bad(`selector.${key}`);
          continue;
        }
        const ids = key === 'tenantIds' || key === 'excludeTenantIds';
        let ok = true;
        list.forEach((entry, i) => {
          const fits = ids
            ? typeof entry === 'string' && UUID.test(entry)
            : typeof entry === 'string' && entry.length >= 1 && entry.length <= SELECTOR_TEXT_MAX;
          if (!fits) {
            ok = false;
            bad(`selector.${key}.${i}`, 'invalid_shape');
          }
        });
        if (ok) selector[key] = ids ? list.map((id: string) => id.toLowerCase()) : [...list];
      }
    }
  }
  return { issues, selector };
}

/** The unique violation of the open-rollout index, by its name now or the one before migration 1210. */
const isOpenRolloutClash = (error: unknown): boolean => {
  const e = error as { code?: unknown; constraint_name?: unknown; message?: unknown } | null;
  if (e?.code !== '23505') return false;
  const named = `${String(e.constraint_name ?? '')} ${String(e.message ?? '')}`;
  return /rollouts_open_(waves|template)_idx/.test(named);
};

/**
 * Contract section 3: checks the inputs' ranges (`ValidationError` with paths), then that the
 * version is a published template version (`version` `unknown_template_version`), then inserts
 * the rollout in state `planning`, created by the staff member of `actor`. A second open rollout
 * of the template is `ConfigConflictError('rollout_open')`. Defaults are the columns' own.
 */
export async function createRollout(input: CreateRolloutInput, actor: Actor): Promise<Rollout> {
  const { issues, selector } = checkInput(input);
  if (issues.length > 0) throw new ValidationError(issues);
  if (typeof actor?.staffId !== 'string' || !UUID.test(actor.staffId)) {
    throw new ValidationError([{ path: 'actor', code: 'invalid_shape' }]);
  }
  const db = authDb('admin');
  const published = await db.query(
    `select 1 from platform.template_versions
      where template_id = $1::uuid and version = $2::int and status = 'published'`,
    [input.templateId, input.version],
  );
  if (published.length === 0) {
    throw new ValidationError([{ path: 'version', code: 'unknown_template_version' }]);
  }
  const columns = ['id', 'template_id', 'target_version', 'state', 'selector', 'created_by'];
  const values = ['$1::uuid', '$2::uuid', '$3::int', `'planning'`, '$4::text::jsonb', '$5::uuid'];
  const params: unknown[] = [
    newId(),
    input.templateId,
    input.version,
    JSON.stringify(selector),
    actor.staffId,
  ];
  const optional: [string, unknown, string][] = [
    ['wave_sizes', input.waveSizes, 'int[]'],
    ['observe_minutes', input.observeMinutes, 'int'],
    ['max_failures', input.maxFailures, 'int'],
    ['error_threshold', input.errorThreshold, 'int'],
    ['note', input.note ?? undefined, 'text'],
  ];
  for (const [column, value, type] of optional) {
    if (value === undefined) continue;
    params.push(value);
    columns.push(column);
    values.push(`$${params.length}::${type}`);
  }
  try {
    const rows = await db.query(
      `insert into platform.rollouts (${columns.join(', ')}) values (${values.join(', ')})
       returning ${ROLLOUT_COLUMNS}`,
      params,
    );
    return rolloutOf(rows[0] as Record<string, unknown>);
  } catch (error) {
    if (isOpenRolloutClash(error)) throw rolloutConflict('rollout_open');
    throw error;
  }
}

// ---- planning (contract section 3) ----

export interface PlanRolloutPageOptions {
  /** The time every planned row records. */
  now: Date;
  /** The lease holder of the caller; null for a rollout nobody leases. */
  holder: string | null;
  /** What is left of the caller's budget in ms; a candidate starts only while it is above 0. */
  left(): number;
  /** Candidates per page; default `ROLLOUT_PLAN_PAGE` (tests). */
  pageSize?: number;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
  /** Told each tenant database whose candidates were passed by because it is not reached. */
  leftOut?: LeftOut;
}

export interface PlanRolloutPageResult {
  planned: number;
  blocked: number;
  skipped: number;
  /** Planning is over: the waves are assigned and the rollout is `ready` or `empty`. */
  finished: boolean;
}

/** The counts of a planned target's change list. */
export interface RolloutTargetSummary {
  added: number;
  changed: number;
  removed: number;
  kept: number;
  merged: number;
}

/**
 * What `rollout_targets.summary` holds: the counts and, only when the upgrade or the rollback
 * written last has some, its notices (`roleConditionNotices`, TUI04S01e), without names.
 */
export type StoredTargetSummary = Partial<RolloutTargetSummary> & {
  notices?: RoleConditionNotice[];
};

/**
 * The notices as a target keeps them: an API key or a webhook by its kind and id. Its name is a
 * member's own words, and the row outlives the tenant (migration 1115), so it stays out.
 */
export const storedNotices = (notices: readonly RoleConditionNotice[]): RoleConditionNotice[] =>
  notices.map((n) =>
    n.acting === undefined ? n : { ...n, acting: { kind: n.acting.kind, id: n.acting.id } },
  );

/**
 * The SQL of `summary` with the notices of the parameter `param` (JSON text) in place of those it
 * holds: an empty list leaves none, null (nobody knows) keeps them.
 */
export const summaryWithNotices = (param: string): string => `case
         when ${param}::text is null then summary
         when ${param}::text = '[]' then summary - 'notices'
         else coalesce(summary, '{}'::jsonb) || jsonb_build_object('notices', ${param}::text::jsonb)
       end`;

/** What one candidate comes to; `null` is no row (the tenant does not pin the template). */
interface Outcome {
  tenant_id: string;
  state: 'planned' | 'blocked' | 'skipped';
  wave: number | null;
  from_version: number | null;
  summary: StoredTargetSummary | null;
  issues: unknown[] | null;
  error_code: string | null;
}

const summaryOf = (items: readonly ChangeItem[]): RolloutTargetSummary => {
  const summary: RolloutTargetSummary = { added: 0, changed: 0, removed: 0, kept: 0, merged: 0 };
  for (const item of items) {
    if (Object.hasOwn(summary, item.change)) summary[item.change as keyof RolloutTargetSummary]++;
  }
  return summary;
};

const row = (
  tenantId: string,
  state: Outcome['state'],
  fields: Partial<Omit<Outcome, 'tenant_id' | 'state'>> = {},
): Outcome => ({
  tenant_id: tenantId,
  state,
  wave: null,
  from_version: null,
  summary: null,
  issues: null,
  error_code: null,
  ...fields,
});

/** The code a refusal of the read half is recorded with: a conflict's reason, else its code. */
const refusalCode = (error: unknown): string =>
  error instanceof ConfigConflictError ? error.reason : fleetErrorCode(error);

/** The issues a refusal carries (`ValidationError`, `ConfigFormatError`), else null. */
const refusalIssues = (error: unknown): unknown[] | null =>
  (error instanceof ValidationError || error instanceof ConfigFormatError) &&
  Array.isArray(error.issues)
    ? error.issues
    : null;

/** The tenant's runtime row: its status (`skipped` `not_active` unless active) and its features. */
async function runtimeOf(tenantId: string) {
  return platformApi('admin').tenant_runtime(tenantId);
}

/**
 * One candidate, confirmed and planned from its own published configuration; nothing is written
 * to the tenant. The read half refusing (no configuration, not pinned, at the target, a stale
 * draft) is sorted by the tenant's published pins, read only then. Throws a `TenantReachOffError` when
 * the tenant's database is not reached: nothing is known of the tenant then.
 */
async function planCandidate(tenantId: string, target: ConfigLayer): Promise<Outcome | null> {
  try {
    let planned: TenantUpgradePlan;
    try {
      planned = await planTenantUpgrade(tenantId, target);
    } catch (refusal) {
      if (refusal instanceof ConfigConflictError && refusal.reason === 'not_provisioned') {
        return null;
      }
      const published = await getPublished(getTenantDb(tenantId));
      const pin = published?.pins.find((p) => p.templateId === target.templateId);
      if (!pin) return null;
      if ((await runtimeOf(tenantId))?.status !== 'active') {
        return row(tenantId, 'skipped', { from_version: pin.version, error_code: 'not_active' });
      }
      if (pin.version >= target.version) {
        return row(tenantId, 'skipped', { from_version: pin.version, error_code: 'at_target' });
      }
      return row(tenantId, 'blocked', {
        from_version: pin.version,
        error_code: refusalCode(refusal),
        issues: refusalIssues(refusal),
      });
    }
    const from = planned.plan.from.version;
    const runtime = await runtimeOf(tenantId);
    if (runtime?.status !== 'active') {
      return row(tenantId, 'skipped', { from_version: from, error_code: 'not_active' });
    }
    const issues = [...planned.plan.issues, ...planned.workflowIssues, ...planned.fieldIssues];
    if (issues.length > 0) return row(tenantId, 'blocked', { from_version: from, issues });
    return row(tenantId, 'planned', {
      from_version: from,
      summary: { ...summaryOf(planned.plan.items), ...withNotices(storedNotices(planned.notices)) },
      wave: runtime.features.includes(STAFF_FEATURE) ? 0 : null,
    });
  } catch (error) {
    if (error instanceof TenantReachOffError) throw error;
    // No message from tenant data: the code only.
    return row(tenantId, 'blocked', { error_code: fleetErrorCode(error) });
  }
}

const list = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === 'string') ? (value as string[]) : null;

/**
 * Up to `limit` active tenants after `after`, by id, of these databases (null: any), matching the
 * selector, without a row in the rollout, and without a health snapshot or whose snapshot pins the
 * template below the target. One platform statement.
 */
const CANDIDATES_SQL = `
select t.id::text as id, lower(t.database_id) as database_id
  from platform.tenants t
 where t.status = 'active'
   and ($1::uuid is null or t.id > $1::uuid)
   and ($2::text[] is null or t.plan_key = any($2::text[]))
   and ($3::text[] is null or t.region = any($3::text[]))
   and ($4::uuid[] is null or t.id = any($4::uuid[]))
   and ($5::uuid[] is null or t.id <> all($5::uuid[]))
   and not exists (select 1 from platform.rollout_targets done
                    where done.rollout_id = $9::uuid and done.tenant_id = t.id)
   and ($10::text[] is null or lower(t.database_id) = any($10::text[]))
   and (not exists (select 1 from platform.tenant_health h where h.tenant_id = t.id)
        or exists (select 1
                     from platform.tenant_health h,
                          jsonb_array_elements(case when jsonb_typeof(h.pins) = 'array'
                                                    then h.pins else '[]'::jsonb end) p
                    where h.tenant_id = t.id
                      and jsonb_typeof(p) = 'object'
                      and p ->> 'templateId' = $6::text
                      and jsonb_typeof(p -> 'version') = 'number'
                      and (p ->> 'version')::numeric < $7::int))
 order by t.id
 limit $8::int`;

/** The outcomes and the cursor in one statement, only while `holder` holds the rollout. */
const WRITE_PAGE_SQL = `
with r as (
  update platform.rollouts
     set cursor = jsonb_set(cursor, '{plan}', $2::text::jsonb)
   where id = $1::uuid and state = 'planning'
     and cursor ->> 'holder' is not distinct from $3::text
  returning id
), ins as (
  insert into platform.rollout_targets
    (rollout_id, tenant_id, wave, state, from_version, summary, issues, error_code, planned_at)
  select $1::uuid, o.tenant_id, o.wave, o.state, o.from_version, o.summary, o.issues,
         o.error_code, $5::timestamptz
    from jsonb_to_recordset($4::text::jsonb) as o(
      tenant_id uuid, wave int, state text, from_version int, summary jsonb, issues jsonb,
      error_code text)
   where exists (select 1 from r)
  on conflict (rollout_id, tenant_id) do nothing
  returning state
)
select (select count(*)::int from r) as moved,
       (select count(*)::int from ins where state = 'planned') as planned,
       (select count(*)::int from ins where state = 'blocked') as blocked,
       (select count(*)::int from ins where state = 'skipped') as skipped`;

/** The planning goes back to the first candidate, only while `holder` holds the rollout. */
const PLAN_AGAIN_SQL = `
update platform.rollouts
   set cursor = jsonb_set(cursor, '{plan}', $2::text::jsonb)
 where id = $1::uuid and state = 'planning'
   and cursor ->> 'holder' is not distinct from $3::text`;

/** The planning position as `cursor.plan` holds it. */
const planJson = (after: string | null, left: readonly string[]): string =>
  JSON.stringify({ after, ...(left.length > 0 ? { left: [...left].sort() } : {}) });

/**
 * The end of planning, in one statement while `holder` holds the rollout: the `planned` targets
 * without a wave get waves 1, 2, … by tenant id (`wave_sizes[0]` of them wave 1, …, the rest wave
 * `wave_sizes.length + 1`), and the rollout becomes `ready`, or `empty` without a planned target.
 */
const FINISH_SQL = `
with r as (
  update platform.rollouts
     set state = case when exists (select 1 from platform.rollout_targets t
                                    where t.rollout_id = $1::uuid and t.state = 'planned')
                      then 'ready' else 'empty' end,
         planned_at = $3::timestamptz,
         finished_at = case when exists (select 1 from platform.rollout_targets t
                                          where t.rollout_id = $1::uuid and t.state = 'planned')
                            then null else $3::timestamptz end
   where id = $1::uuid and state = 'planning'
     and cursor ->> 'holder' is not distinct from $2::text
  returning state, wave_sizes
), bounds as (
  select i as wave, sum(r.wave_sizes[i]) over (order by i) as upto
    from r, generate_subscripts(r.wave_sizes, 1) as i
), ranked as (
  select tenant_id, row_number() over (order by tenant_id) as n
    from platform.rollout_targets
   where rollout_id = $1::uuid and state = 'planned' and wave is null
), waves as (
  update platform.rollout_targets t
     set wave = coalesce((select min(b.wave) from bounds b where b.upto >= ranked.n),
                         (select coalesce(array_length(r.wave_sizes, 1), 0) + 1 from r))
    from ranked
   where t.rollout_id = $1::uuid and t.tenant_id = ranked.tenant_id and exists (select 1 from r)
  returning 1
)
select r.state, (select count(*)::int from waves) as waved from r`;

/**
 * Contract section 3: plans one page of the rollout's candidates. Returns the rows written by this
 * page; `finished` once a page found no candidate and planning ended. A rollout that is not
 * `planning` has nothing to plan (`finished`); a caller that does not hold it (`holder`) writes
 * nothing. The cursor moves to the highest candidate whose outcome and every earlier one's is
 * written, so a page cut off by `left()` resumes where it stopped. Tenants of a database that is not
 * reached are passed by (see the top of this file), and `finished` is not said before they are planned.
 */
export async function planRolloutPage(
  rolloutId: string,
  opts: PlanRolloutPageOptions,
): Promise<PlanRolloutPageResult> {
  const none = (finished: boolean): PlanRolloutPageResult => ({
    planned: 0,
    blocked: 0,
    skipped: 0,
    finished,
  });
  if (typeof rolloutId !== 'string' || !UUID.test(rolloutId)) {
    throw new RolloutNotFoundError(String(rolloutId));
  }
  const db = authDb('admin');
  const [rollout] = await db.query<Record<string, unknown>>(
    `select template_id::text as template_id, target_version, state, selector, cursor
       from platform.rollouts where id = $1::uuid`,
    [rolloutId],
  );
  if (!rollout) throw new RolloutNotFoundError(rolloutId);
  if (rollout.state !== 'planning') return none(true);
  const cursor = (json(rollout.cursor) ?? {}) as RolloutCursor;
  if ((cursor.holder ?? null) !== opts.holder) return none(false);
  const templateId = String(rollout.template_id);
  const version = Number(rollout.target_version);
  const selector = (json(rollout.selector) ?? {}) as Record<string, unknown>;
  const pageSize =
    Number.isInteger(opts.pageSize) && (opts.pageSize as number) > 0
      ? (opts.pageSize as number)
      : ROLLOUT_PLAN_PAGE;

  const candidatesAfter = (after: string | null, limit: number, databases: string[] | null) =>
    db.query<{ id: string; database_id: string }>(CANDIDATES_SQL, [
      after,
      list(selector.planKeys),
      list(selector.regions),
      list(selector.tenantIds),
      list(selector.excludeTenantIds),
      templateId,
      version,
      limit,
      rolloutId,
      databases,
    ]);
  const candidates = await candidatesAfter(cursor.plan?.after ?? null, pageSize, null);
  const left = new Set(list(cursor.plan?.left) ?? []);

  if (candidates.length === 0) {
    // Not when their tenants were closed or moved meanwhile: nobody waits there any more.
    if (left.size > 0 && (await candidatesAfter(null, 1, [...left])).length > 0) {
      const still = await unreachedOf(left, opts.reachOf);
      for (const databaseId of still) opts.leftOut?.(databaseId);
      if (still.length < left.size) {
        await db.query(PLAN_AGAIN_SQL, [rolloutId, planJson(null, still), opts.holder]);
      }
      return none(false);
    }
    const [done] = await db.query(FINISH_SQL, [rolloutId, opts.holder, opts.now.toISOString()]);
    return none(done !== undefined);
  }

  const found = await platformApi('admin').template_version(templateId, version);
  if (!found) throw new Error(`template version ${templateId}@${version} is missing`);
  const target: ConfigLayer = {
    templateId: found.templateId,
    version: found.version,
    doc: found.doc,
  };

  const passBy = (databaseId: string): null => {
    left.add(databaseId);
    opts.leftOut?.(databaseId);
    return null;
  };
  const off = new Set(
    await unreachedOf(
      candidates.map((c) => c.database_id),
      opts.reachOf,
    ),
  );
  // `undefined`: not started (no time left); `null`: no row; else the row to write.
  const outcomes = await mapLimit(candidates, ROLLOUT_CONCURRENCY, async (candidate) => {
    if (!(opts.left() > 0)) return undefined;
    if (off.has(candidate.database_id)) return passBy(candidate.database_id);
    try {
      return await planCandidate(candidate.id, target);
    } catch (error) {
      // Not reached any more since it was asked.
      if (error instanceof TenantReachOffError) return passBy(candidate.database_id);
      throw error;
    }
  });
  let decided = 0;
  while (decided < outcomes.length && outcomes[decided] !== undefined) decided++;
  if (decided === 0) return none(false);
  const rows = outcomes.slice(0, decided).filter((o): o is Outcome => o != null);
  const [written] = await db.query<Record<string, unknown>>(WRITE_PAGE_SQL, [
    rolloutId,
    planJson(candidates[decided - 1]?.id ?? null, [...left]),
    opts.holder,
    JSON.stringify(rows),
    opts.now.toISOString(),
  ]);
  return {
    planned: Number(written?.planned ?? 0),
    blocked: Number(written?.blocked ?? 0),
    skipped: Number(written?.skipped ?? 0),
    finished: false,
  };
}
