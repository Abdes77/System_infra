// `totalsRollups.*` of the staff API (docs/design/part-32.md 4.3, "Staff", track TS9B): which
// stored totals a tenant keeps and how they are doing, and adding, rebuilding and switching one
// off or on by hand. No answer, audit row or event holds a record value, a bucket, a dimension
// value or a sum: ids, counts, states and times only.
//
// No request opens a tenant database: the staff tasks of the same names (T12H,
// `../staff-tasks/kinds/totals-rollups.ts`) do the work with the functions below, on the database and the
// record types they are given. The runner writes the tenant's own log first: staff looked at
// (`staff_access.totals_read`) or changed (`staff_access.totals_write`) its stored totals. The functions
// stand here because this file alone of the staff side may use the maintenance code
// (`tools/checks/rollup-importers.json`).
//
// Each write is one `commitChange` as the admin role with the staff member as actor, under the
// tenant's lock on its stored totals. It queues `totals.sync` in the same change, which builds or
// deletes. A tenant without the feature `totals.rollups` may be prepared: its rollups stay
// `building`, unused (the job is skipped), until the daily check switches them off (reason
// `feature_off`) and purges their data; the plan brings staff rollups back with the feature.
//
// A replaced rollup is never given the reason `staff` by a rebuild: that reason is staff's "off",
// which the plan never undoes (`planRollups`), so a rebuild would forbid the definition for good.

import {
  commitChange,
  type Json,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { jobEvent } from '@erp/jobs';
import type { SchemaView } from '@erp/records';
import {
  ACTIVE,
  insertRollup,
  isActive,
  lockTotals,
  rebuildRollups,
  type StoredRollup,
  setRollupState,
  storedRollups,
  TotalsBusy,
} from '@erp/records/rollup-maintenance';
import {
  defHash,
  definitionAllowed,
  type RollupDef,
  TOTALS_MAX_DIMS,
  TOTALS_MAX_MEASURES,
  TOTALS_ROLLUPS_PER_TENANT,
  TOTALS_ROLLUPS_PER_TYPE,
} from '@erp/records/rollup-plan';
import { TOTALS_SYNC_JOB } from '@erp/server';
import { runStaffTask } from '../staff-tasks/request.ts';
import { type AdminContext, impl } from './base.ts';

const FEATURE = 'totals.rollups';
/** The reason of a rollup that a staff rebuild replaced. */
const REBUILT = 'rebuild';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Raise = Record<string, (options?: unknown) => Error>;

const invalid = (errors: unknown, path: string, code = 'invalid'): Error =>
  (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } }) as Error;
const conflict = (errors: unknown, reason: 'exists' | 'busy'): Error =>
  (errors as Raise).CONFLICT?.({ data: { reason } }) as Error;
const notFound = (errors: unknown): Error => (errors as Raise).NOT_FOUND?.() as Error;

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

/** The features of the tenant; `NOT_FOUND` for no tenant. */
async function featuresOf(tenantId: string, errors: unknown): Promise<readonly string[]> {
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  if (!runtime) throw notFound(errors);
  return runtime.features;
}

// ---- the work of the staff tasks ----

/** Who asked for a change, as the tenant's audit row names them. */
export interface AskedBy {
  staffId: string;
  requestId: string;
}

/** The rollup of this tenant with the id, or `NOT_FOUND`. */
async function rollupOf(tx: TenantReadTx, rollupId: string, errors: unknown) {
  const [rollup] = await storedRollups(tx, { ids: [rollupId] });
  if (!rollup) throw notFound(errors);
  return rollup;
}

/** The limit that one more active rollup of the type would pass: the input member it names. */
function fullOf(active: StoredRollup[], typeId: string): 'typeId' | 'tenantId' | null {
  if (active.filter((r) => r.typeId === typeId).length >= TOTALS_ROLLUPS_PER_TYPE) return 'typeId';
  return active.length >= TOTALS_ROLLUPS_PER_TENANT ? 'tenantId' : null;
}

/**
 * One change of the tenant's stored totals: `apply` runs under the lock and answers the ids of the
 * audit detail; `totals.sync` is queued with it.
 */
async function change<T extends Record<string, string | boolean>>(
  { staffId, requestId }: AskedBy,
  db: TenantDb,
  what: { action: string; object: { kind: string; id: string } },
  errors: unknown,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  try {
    return await commitChange<T>(db, {
      actor: { userId: null, staffId, requestId },
      ...what,
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await lockTotals(tx, 'wait');
        return apply(tx);
      },
      audit: (ids): Json => ({ ...ids }),
      events: () => [jobEvent(TOTALS_SYNC_JOB, {})],
    });
  } catch (error) {
    // A rollup was switched off meanwhile by a write that takes no lock (`switchOffRollupsOf`).
    if (error instanceof TotalsBusy) throw conflict(errors, 'busy');
    throw error;
  }
}

export async function readTotals(db: TenantDb, schema: SchemaView, errors: unknown) {
  const features = await featuresOf(db.tenantId, errors);
  const rollups = await db.read((tx) => storedRollups(tx));
  const keys = new Map(schema.types.map((t) => [t.id, t.key]));
  return {
    feature: features.includes(FEATURE),
    rollups: rollups.map((r) => ({
      id: r.id,
      typeId: r.typeId,
      typeKey: keys.get(r.typeId) ?? null,
      dateField: r.dateField,
      grain: r.grain,
      dims: r.dims,
      measures: r.measures,
      source: r.source,
      state: r.state,
      reason: r.reason,
      rowCount: r.rowCount,
      memberCount: r.memberCount,
      syncedAt: iso(r.syncedAt),
      checkedAt: iso(r.checkedAt),
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

/** The definition `create` is asked for. */
export interface Requested {
  typeId: string;
  dateField: string | null;
  dims: string[];
  measures: string[];
}

/**
 * The definition a request asks for, as the plan would store it (dims and measures sorted), with
 * its hash; `VALIDATION` naming the first member the record type does not allow. Each member is
 * judged alone by `definitionAllowed`.
 */
function definitionOf(input: Requested, schema: SchemaView, errors: unknown) {
  const type = schema.types.find((t) => t.id === input.typeId);
  if (!type) throw invalid(errors, 'typeId');
  const none = { typeId: type.id, dateField: null, grain: 'none' as const, dims: [], measures: [] };
  const { dateField, dims, measures } = input;
  const grain: RollupDef['grain'] | undefined =
    dateField === null
      ? 'none'
      : (['day', 'hour'] as const).find((g) =>
          definitionAllowed({ ...none, grain: g, dateField }, type),
        );
  if (!grain) throw invalid(errors, 'dateField');
  const members = (name: 'dims' | 'measures', refs: string[], max: number) => {
    if (refs.length > max) throw invalid(errors, name);
    refs.forEach((ref, i) => {
      if (refs.indexOf(ref) !== i || !definitionAllowed({ ...none, [name]: [ref] }, type)) {
        throw invalid(errors, `${name}.${i}`);
      }
    });
    return [...refs].sort();
  };
  const definition = {
    typeId: type.id,
    dateField,
    grain,
    dims: members('dims', dims, TOTALS_MAX_DIMS),
    measures: members('measures', measures, TOTALS_MAX_MEASURES),
  };
  return { ...definition, defHash: defHash(definition, type) };
}

/** Stores the definition; answers the ids of the audit rows. */
export async function createTotals(
  by: AskedBy,
  db: TenantDb,
  schema: SchemaView,
  asked: Requested,
  errors: unknown,
): Promise<{ rollupId: string; typeId: string }> {
  const def = definitionOf(asked, schema, errors);
  return change(
    by,
    db,
    { action: 'totalsRollups.create', object: { kind: 'totals', id: db.tenantId } },
    errors,
    async (tx) => {
      const active = await storedRollups(tx, { states: ACTIVE });
      if (active.some((r) => r.typeId === def.typeId && r.defHash === def.defHash)) {
        throw conflict(errors, 'exists');
      }
      const full = fullOf(active, def.typeId);
      if (full) throw invalid(errors, full);
      const rollupId = await insertRollup(tx, def, 'staff');
      if (rollupId === null) throw conflict(errors, 'exists');
      return { rollupId, typeId: def.typeId };
    },
  );
}

/**
 * Replaces the rollup, whatever its state, by a new one in `building` with a new id, which it
 * answers. An active one is switched off first. `VALIDATION` when the record type does not allow
 * the definition any more (or one more active rollup would pass a limit), `CONFLICT` when another
 * active rollup has it already; nothing is changed then.
 */
async function renew(
  tx: TenantWriteTx,
  old: StoredRollup,
  schema: SchemaView,
  errors: unknown,
): Promise<string> {
  const type = schema.types.find((t) => t.id === old.typeId);
  if (!type || !definitionAllowed(old, type)) throw invalid(errors, 'rollupId');
  const before = await storedRollups(tx, { states: ACTIVE });
  if (isActive(old)) await setRollupState(tx, [old.id], 'disabled', REBUILT);
  // It is off by now, so this only stores the new one, its hash against today's type.
  const { inserted } = await rebuildRollups(tx, [old.id], 'staff', schema);
  if (inserted === 0) throw conflict(errors, 'exists');
  // Thrown after the insert, so a duplicate is told before a limit; the change rolls back.
  if (!isActive(old) && fullOf(before, old.typeId)) throw invalid(errors, 'rollupId');
  const made = await activeWith(tx, old.typeId, defHash(old, type));
  if (!made) throw new Error('stored totals: the rebuilt rollup is not there');
  return made.id;
}

/** The active rollup of the type that has the definition with this hash. */
async function activeWith(tx: TenantReadTx, typeId: string, hash: string) {
  const active = await storedRollups(tx, { typeId, states: ACTIVE });
  return active.find((r) => r.defHash === hash);
}

/**
 * Whether the newest row of a definition that staff switched off is such an "off" too: that row
 * decides (`planRollups`), so an older one no longer holds the definition off.
 */
async function isLastWord(tx: TenantReadTx, old: StoredRollup): Promise<boolean> {
  const rows = await storedRollups(tx, { typeId: old.typeId });
  return rows.findLast((r) => r.defHash === old.defHash)?.reason === 'staff';
}

/**
 * Staff's "off" of a rollup that is off already for another reason (`unused`, `feature_off`, ...),
 * or that a newer one followed since, which the daily plan would undo: the definition is stored
 * anew, under a new id, as switched off by staff, and that newest row decides from then on.
 * Answers the new id; null when there is nothing to hold off: the record type no longer allows the
 * definition, or an active rollup has it (switching that one off is what counts).
 */
async function holdOff(
  tx: TenantWriteTx,
  old: StoredRollup,
  schema: SchemaView,
): Promise<string | null> {
  const type = schema.types.find((t) => t.id === old.typeId);
  if (!type || !definitionAllowed(old, type)) return null;
  const hash = defHash(old, type);
  if (await activeWith(tx, old.typeId, hash)) return null;
  await rebuildRollups(tx, [old.id], 'staff', schema);
  const made = await activeWith(tx, old.typeId, hash);
  if (!made) throw new Error('stored totals: the rollup to switch off is not there');
  // Never built: it is off before anybody else sees it.
  await setRollupState(tx, [made.id], 'disabled', 'staff');
  return made.id;
}

/** Rebuilds the rollup under a new id; answers the ids of the audit rows. */
export const renewTotals = (
  by: AskedBy,
  db: TenantDb,
  schema: SchemaView,
  rollupId: string,
  errors: unknown,
): Promise<{ rollupId: string; newRollupId: string }> =>
  change(
    by,
    db,
    { action: 'totalsRollups.rebuild', object: { kind: 'totals_rollup', id: rollupId } },
    errors,
    async (tx) => {
      const old = await rollupOf(tx, rollupId, errors);
      return { rollupId: old.id, newRollupId: await renew(tx, old, schema, errors) };
    },
  );

/** Switches the rollup on or off; answers what the audit rows say. */
export const switchTotals = (
  by: AskedBy,
  db: TenantDb,
  schema: SchemaView,
  { rollupId, enabled }: { rollupId: string; enabled: boolean },
  errors: unknown,
): Promise<Record<string, string | boolean>> =>
  change(
    by,
    db,
    { action: 'totalsRollups.setEnabled', object: { kind: 'totals_rollup', id: rollupId } },
    errors,
    async (tx) => {
      const old = await rollupOf(tx, rollupId, errors);
      const ids: Record<string, string | boolean> = { rollupId: old.id, enabled };
      if (enabled) {
        // One that is active stays as it is.
        if (!isActive(old)) ids.newRollupId = await renew(tx, old, schema, errors);
      } else if (isActive(old)) {
        await setRollupState(tx, [old.id], 'disabled', 'staff');
      } else if (old.reason !== 'staff' || !(await isLastWord(tx, old))) {
        const held = await holdOff(tx, old, schema);
        if (held !== null) ids.newRollupId = held;
      }
      return ids;
    },
  );

// ---- the requests ----

/**
 * Refuses what needs no tenant database, in this order: no id (`VALIDATION`), no tenant, a rollup id that
 * is none (`NOT_FOUND`). A repeated call (`context.staffTask`) waits for its task, whose tenant may be gone
 * by now: it is not asked for. Answers the tenant's id as the task holds it.
 */
async function askable(
  { staffTask }: AdminContext,
  { tenantId, rollupId }: { tenantId: string; rollupId?: string },
  errors: unknown,
): Promise<string> {
  if (!UUID.test(tenantId)) throw invalid(errors, 'tenantId', 'invalid_id');
  if (staffTask === undefined) await featuresOf(tenantId, errors);
  if (rollupId !== undefined && !UUID.test(rollupId)) throw notFound(errors);
  return tenantId.toLowerCase();
}

export const totalsRollupsTenant = impl.totalsRollups.tenant.handler(
  async ({ input, context, errors }) => {
    const tenantId = await askable(context, input, errors);
    return runStaffTask<Awaited<ReturnType<typeof readTotals>>>(
      context,
      'totalsRollups.tenant',
      tenantId,
      { tenantId },
    );
  },
);

export const totalsRollupsCreate = impl.totalsRollups.create.handler(
  async ({ input, context, errors }) => {
    const tenantId = await askable(context, { tenantId: input.tenantId }, errors);
    const { typeId, dateField, dims, measures } = input;
    return runStaffTask<{ id: string }>(context, 'totalsRollups.create', tenantId, {
      tenantId,
      typeId,
      dateField,
      dims,
      measures,
    });
  },
);

export const totalsRollupsRebuild = impl.totalsRollups.rebuild.handler(
  async ({ input, context, errors }) => {
    const tenantId = await askable(context, input, errors);
    const { rollupId } = input;
    return runStaffTask<{ id: string }>(context, 'totalsRollups.rebuild', tenantId, {
      tenantId,
      rollupId,
    });
  },
);

export const totalsRollupsSetEnabled = impl.totalsRollups.setEnabled.handler(
  async ({ input, context, errors }) => {
    const tenantId = await askable(context, input, errors);
    const { rollupId, enabled } = input;
    return runStaffTask<{ ok: true }>(context, 'totalsRollups.setEnabled', tenantId, {
      tenantId,
      rollupId,
      enabled,
    });
  },
);
