// Which stored totals a tenant keeps (docs/design/part-32.md 2.3 and 2.17, track TS9B): the figures
// and charts of its published pages over large record types, with the fields the read rules of its
// roles use. The rules of the plan itself are `planRollups`; this file reads what it needs, and
// writes the difference.
//
// It first decides without a lock: a tenant with nothing to change gets no change, so no audit row.
// Else it takes the tenant's lock, reads the rollups again and decides anew. A rollup may be
// switched off without that lock (`maintain.ts`), which ends the change with `TotalsBusy`: it is
// decided once more. So it is when a publish came between the configuration it read and the lock:
// the run of that publish may be done already, and the older plan would undo it until the next day.
import { type EffectiveConfig, nodesOf, rolesOf, toSchemaView } from '@erp/config';
import type { Json, TenantReadTx } from '@erp/db';
import { type JobContext, jobEvent } from '@erp/jobs';
import {
  expandRoleVars,
  ROLE_VARIABLES,
  RoleVarsError,
  type UserAttributes,
} from '@erp/permissions';
import type { AccessRule, SchemaView } from '@erp/records';
import {
  insertRollup,
  isActive,
  lockTotals,
  markUnneeded,
  readPass,
  rebuildReasonOf,
  rebuildRollups,
  type StoredRollup,
  setRollupState,
  storedRollups,
  TotalsBusy,
} from '@erp/records/rollup-maintenance';
import {
  definitionAllowed,
  type PlanInput,
  type PlanResult,
  type PlanRole,
  planRollups,
  TOTALS_PLAN_FROM,
  TOTALS_UNUSED_DAYS,
} from '@erp/records/rollup-plan';
import { TOTALS_SYNC_JOB } from '../jobs/totals-sync.ts';
import { publishedConfigOf } from '../usage-sweep.ts';
import { totalsShapesOf } from './shapes.ts';

export const TOTALS_PLAN_ACTION = 'totals.plan';
export const TOTALS_PLAN_TOPIC = 'totals.planned';

/** How often one run decides anew when something it read was changed beside it. */
const ATTEMPTS = 3;
const UNUSED_MS = TOTALS_UNUSED_DAYS * 86_400_000;

export interface PlanTenantOptions {
  /** A record type is planned from this many live records on; default `TOTALS_PLAN_FROM`. */
  from?: number;
  /** The clock of `TOTALS_UNUSED_DAYS`; default the process's. */
  now?: () => Date;
  /** The published configuration of a tenant; default `publishedConfigOf`. */
  configOf?: (tenantId: string) => Promise<EffectiveConfig>;
}

export interface TenantPlan {
  /** New rollups, those that replace another one included. */
  created: number;
  /** Active rollups that were there and are needed. */
  kept: number;
  /** Planned rollups no longer needed, not yet for `TOTALS_UNUSED_DAYS`. */
  unneeded: number;
  /** Rollups switched off by this run. */
  disabled: number;
}

// ---------- what the plan reads of the configuration ----------

/** One fixed id per role variable: a rule on it gives the field it is compared with. */
const PLACEHOLDERS: Partial<UserAttributes> = Object.fromEntries(
  ROLE_VARIABLES.map(({ attribute, kind }, i) => {
    const id = `00000000-0000-4000-8000-0000000001${String(i + 1).padStart(2, '0')}`;
    return [attribute, kind === 'list' ? [id] : id];
  }),
);

/**
 * A read rule with its role variables replaced. One that cannot be expanded is left out, which
 * `planRollups` counts as unmappable: the people of that role get their totals live.
 */
function readRule(read: AccessRule | undefined): { read?: AccessRule } {
  if (read?.when === undefined) return read ? { read } : {};
  try {
    return {
      read: { ...read, when: expandRoleVars(read.when, PLACEHOLDERS) as typeof read.when },
    };
  } catch (error) {
    if (error instanceof RoleVarsError) return {};
    throw error;
  }
}

/** Every role of the configuration as `planRollups` takes it. */
function planRoles(config: EffectiveConfig): PlanRole[] {
  const ids = config.objects.filter((o) => o.kind === 'role').map((o) => o.id);
  return rolesOf(config, ids).map(({ id, rules }) => ({
    id,
    rules: Object.fromEntries(
      Object.entries(rules).map(([typeId, rule]) => [typeId, readRule(rule.read)]),
    ),
  }));
}

/** What the published configuration asks of stored totals, over the types `large`. */
function wantedOf(
  config: EffectiveConfig,
  schema: SchemaView,
  large: ReadonlySet<string>,
): Omit<PlanInput, 'existing'> {
  return {
    types: schema.types.filter((t) => large.has(t.id)),
    // Every page, whatever role or feature it is for; `planRollups` drops what cannot be planned.
    shapes: config.objects.flatMap((o) =>
      o.kind === 'page' ? nodesOf(o.body.root).flatMap((node) => totalsShapesOf(node, schema)) : [],
    ),
    roles: planRoles(config),
  };
}

/** The record types with at least `from` live records, as `records.counts` last counted them. */
async function largeTypes(tx: TenantReadTx, from: number): Promise<Set<string>> {
  const rows = await tx.query<{ id: string }>(
    `select c.type_id::text as id from tenant.record_counts c
      where c.tenant_id = $1::uuid and c.live_count >= $2::bigint`,
    [tx.tenantId, from],
  );
  return new Set(rows.map((r) => r.id));
}

/** The published version of the tenant, which only goes up; null without a configuration. */
async function versionOf(tx: TenantReadTx): Promise<number | null> {
  const [row] = await tx.query<{ version: number }>(
    `select s.published_version as version from tenant.config_state s where s.tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  return row ? Number(row.version) : null;
}

// ---------- the difference with what is stored ----------

const definitionKey = (r: StoredRollup) =>
  JSON.stringify([r.typeId, r.dateField, r.grain, r.dims, r.measures]);

interface Difference {
  rollups: StoredRollup[];
  /** Planned rollups whose definition no longer fits the record type. */
  stale: string[];
  /** Staff rollups that were switched off with the feature, which the tenant has again. */
  returning: string[];
  plan: PlanResult;
  /** Needed again: their `unneeded_since` is cleared. */
  clear: string[];
  /** Not needed since this run. */
  mark: string[];
  /** Not needed for `TOTALS_UNUSED_DAYS`. */
  unused: string[];
}

async function differenceOf(
  tx: TenantReadTx,
  wanted: Omit<PlanInput, 'existing'>,
  schema: SchemaView,
  at: Date,
): Promise<Difference> {
  const rollups = await storedRollups(tx);
  // After the rollups: against an older pass a cursor that has moved on looks like a new epoch.
  const pass = await readPass(tx);
  const typeOf = (r: StoredRollup) => schema.types.find((t) => t.id === r.typeId);
  const planned = rollups.filter((r) => r.source === 'plan' && isActive(r));

  // The one made last says what became of a definition: a staff rollup that came back and was then
  // switched off by staff stays off, whatever an older row says.
  const last = new Map(rollups.map((r) => [definitionKey(r), r.id]));
  const active = new Set(rollups.filter(isActive).map(definitionKey));
  const returning = rollups.filter((r) => {
    if (r.source !== 'staff' || r.state !== 'disabled' || r.reason !== 'feature_off') return false;
    const key = definitionKey(r);
    const type = typeOf(r);
    return last.get(key) === r.id && !active.has(key) && !!type && definitionAllowed(r, type);
  });

  const plan = planRollups({ ...wanted, existing: rollups });
  const unneeded = planned.filter((r) => plan.unneeded.includes(r.id));
  const ids = (of: StoredRollup[]) => of.map((r) => r.id);
  return {
    rollups,
    stale: ids(planned.filter((r) => rebuildReasonOf(r, typeOf(r), pass) === 'config')),
    returning: ids(returning),
    plan,
    clear: ids(planned.filter((r) => r.unneededSince !== null && plan.keep.includes(r.id))),
    mark: ids(unneeded.filter((r) => r.unneededSince === null)),
    unused: ids(
      unneeded.filter(
        (r) => r.unneededSince !== null && at.getTime() - r.unneededSince.getTime() >= UNUSED_MS,
      ),
    ),
  };
}

const isEmpty = (d: Difference) =>
  [d.stale, d.returning, d.plan.create, d.clear, d.mark, d.unused].every((x) => x.length === 0);

/**
 * Gives the tenant of the run exactly the rollups its published figures and charts over large
 * record types need, in one change: missing ones are stored (state `building`), planned ones no
 * longer needed are marked, and switched off after `TOTALS_UNUSED_DAYS`. A new or switched-off
 * rollup queues `totals.sync` in the same change. Staff rollups are only touched when the feature
 * is back. Nothing to change: nothing is written.
 */
export async function planTenant(
  ctx: JobContext,
  options: PlanTenantOptions = {},
): Promise<TenantPlan> {
  const { db, tenantId } = ctx;
  const at = (options.now ?? (() => new Date()))();
  for (let attempt = 1; ; attempt += 1) {
    // The version is read before the configuration, so what is loaded is this one or a newer one.
    const found = await db.read(async (tx) => ({
      large: await largeTypes(tx, options.from ?? TOTALS_PLAN_FROM),
      any: (await storedRollups(tx)).length > 0,
      version: await versionOf(tx),
    }));
    // Most tenants: nothing large, nothing stored. Their configuration is not read.
    if (found.large.size === 0 && !found.any) {
      return { created: 0, kept: 0, unneeded: 0, disabled: 0 };
    }
    const config = await (options.configOf ?? publishedConfigOf)(tenantId);
    const schema = toSchemaView(config);
    const wanted = wantedOf(config, schema, found.large);
    const look = (tx: TenantReadTx) => differenceOf(tx, wanted, schema, at);
    const now = await db.read(look);
    if (isEmpty(now)) {
      const { keep, unneeded } = now.plan;
      return { created: 0, kept: keep.length, unneeded: unneeded.length, disabled: 0 };
    }
    try {
      return await ctx.commit<TenantPlan>({
        actor: ctx.actor,
        action: TOTALS_PLAN_ACTION,
        object: { kind: 'totals', id: tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await lockTotals(tx, 'wait');
          // A publish meanwhile: what was read is not what is published.
          if ((await versionOf(tx)) !== found.version) throw new TotalsBusy();
          const before = await look(tx);
          // What was to change is changed already: no audit row for nothing.
          if (isEmpty(before)) throw new TotalsBusy();
          const returned = await rebuildRollups(tx, before.returning, 'feature', schema);
          const replaced = await rebuildRollups(tx, before.stale, 'config', schema);
          const { plan, clear, mark, unused } = await look(tx);
          let created = returned.inserted + replaced.inserted;
          for (const def of plan.create) {
            if ((await insertRollup(tx, def, 'plan')) !== null) created += 1;
          }
          await markUnneeded(tx, clear, null);
          await markUnneeded(tx, mark, at);
          const off = await setRollupState(tx, unused, 'disabled', 'unused');
          const old = new Set(before.rollups.map((r) => r.id));
          return {
            created,
            kept: plan.keep.filter((id) => old.has(id)).length,
            unneeded: plan.unneeded.length - unused.length,
            disabled: replaced.disabled + off,
          };
        },
        audit: (counts): Json => ({ ...counts }),
        events: (counts) => [
          { topic: TOTALS_PLAN_TOPIC, payload: { ...counts } },
          ...(counts.created + counts.disabled > 0 ? [jobEvent(TOTALS_SYNC_JOB, {})] : []),
        ],
      });
    } catch (error) {
      if (!(error instanceof TotalsBusy) || attempt === ATTEMPTS) throw error;
    }
  }
}
