// Links between records (docs/contracts/records.md §1.8, §6.10; design part 03, D7 and D9). For
// every `reference` and `multiReference` value the store keeps one `tenant.record_links` row per
// pointed-at id, in the transaction of the save. The record's own value stays the source: the
// rows only answer "who points at this record" when it is deleted, and no read path returns
// them. The target of a reference is not checked when it is set (records.md §6.8).
//
// After a delete, `applyDeleteRules` carries out the rule of every field that pointed at the
// deleted record (D9): `clear` (the default) and `cascade`, through system writes.
import {
  type Actor,
  type Change,
  commitChange,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import {
  type FieldDef,
  type FieldValue,
  type HistoryCause,
  type RecordTypeDef,
  RecordTypeMovingError,
  type SchemaView,
  type Values,
} from '../contract.ts';
import { afterRemove, afterSave } from './after-write.ts';
import { changedComputed, computedSets, computeStored, hasStored, systemRow } from './computed.ts';
import { rowColumns, tableOf, type toRow, UUID } from './get.ts';
import type { VersionRow } from './history.ts';
import { isMoving, refuseWhileMoving } from './placement.ts';
import { columnSets, rowValues } from './row-values.ts';

/** The field types whose values point at records. */
const LINK_TYPES: ReadonlySet<string> = new Set(['reference', 'multiReference']);

type Changes = Record<string, [FieldValue | null, FieldValue | null]>;

/** The record ids of a stored `reference` or `multiReference` value, each once. */
function idsOf(value: FieldValue | null): string[] {
  const list: unknown[] = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  return [...new Set(list.filter((v): v is string => typeof v === 'string' && UUID.test(v)))];
}

/**
 * Brings the link rows of record `id` of `type` in line with the new values of `changes` (field id
 * to `[old, new]`, stored forms): for each changed `reference` or `multiReference` field the rows
 * of ids that are no longer in the value are deleted and the ids of the value get a row
 * (`on conflict do nothing`). The rows are compared with the new value itself, not with the old
 * one, so a row that is missing or left over is put right by the next save of the field. Every
 * row carries the tenant id of the writing transaction.
 */
export async function syncLinks(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  changes: Changes,
): Promise<void> {
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [fieldId, change] of Object.entries(changes)) {
    const field = fields.get(fieldId);
    if (!field || !LINK_TYPES.has(field.type)) continue;
    const ids = JSON.stringify(idsOf(change[1]));
    await tx.query(
      `delete from tenant.record_links
       where tenant_id = $1::uuid and from_record_id = $2::uuid and field_id = $3::uuid
         and to_record_id not in (select jsonb_array_elements_text($4::jsonb)::uuid)`,
      [tx.tenantId, id, field.id, ids],
    );
    await tx.query(
      `insert into tenant.record_links
         (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
       select $1::uuid, $2::uuid, $3::uuid, $4::uuid, e::uuid
       from jsonb_array_elements_text($5::jsonb) e
       on conflict do nothing`,
      [tx.tenantId, type.id, id, field.id, ids],
    );
  }
}

/**
 * Deletes the link rows of record `id` of `type`: those whose `from_type_id` and `from_record_id`
 * are the record's. A record id is unique within the table of its type only (records.md §6.8), so
 * the type is part of the key (§1.8): the rows of a record of another type that has the same id
 * stay.
 */
export async function removeLinks(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  await tx.query(
    `delete from tenant.record_links
     where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid`,
    [tx.tenantId, type.id, id],
  );
}

/**
 * True when a live record other than the record itself points at record `id` of `type` through a
 * field of the published `schema` whose `onDelete` is `block` and whose `targetTypeId` is `type`
 * (design D9). Whether the caller may read the pointing record does not matter, and the answer
 * names nothing of it. The pointing rows are looked up per pointing type through `tableOf`, so a
 * pointing record that is deleted, of a type or field no longer in the schema, or a field
 * without `block` never blocks. Only the record itself is left out: a record of another type that
 * has the same id (ids are unique per table only) blocks like any other.
 */
export async function blockedBy(
  tx: TenantWriteTx,
  schema: SchemaView,
  type: RecordTypeDef,
  id: string,
): Promise<boolean> {
  for (const from of schema.types) {
    const fields = from.fields
      .filter((f) => LINK_TYPES.has(f.type) && f.onDelete === 'block' && f.targetTypeId === type.id)
      .map((f) => f.id);
    if (fields.length === 0) continue;
    const notItself = from.id === type.id ? 'and l.from_record_id <> $2::uuid' : '';
    const rows = await tx.query(
      `select 1 from tenant.record_links l
       join ${tableOf(from)} r on r.tenant_id = l.tenant_id and r.id = l.from_record_id
       where l.tenant_id = $1::uuid and l.to_record_id = $2::uuid
         and l.field_id in (select jsonb_array_elements_text($3::jsonb)::uuid)
         and l.from_type_id = $4::uuid ${notItself}
         and r.type_id = $4::uuid and r.deleted_at is null
       limit 1`,
      [tx.tenantId, id, JSON.stringify(fields), from.id],
    );
    if (rows.length > 0) return true;
  }
  return false;
}

/**
 * Refuses (`RecordTypeMovingError`) the delete of record `id` of `type` while a delete rule of it,
 * `clear` or `cascade`, would have to write a live record of a type that is being moved. The rules
 * run after the delete committed, so the delete waits instead of leaving them half done. The error
 * names `type`, never the pointing type: like `ReferencedError` it tells a caller who may not read
 * the pointing record nothing of it.
 */
export async function refuseRulesOnMoving(
  tx: TenantWriteTx,
  schema: SchemaView,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  for (const from of schema.types) {
    if (!isMoving(from.id)) continue;
    const fields = fieldsTargeting(from, type.id)
      .filter((f) => f.onDelete !== 'block')
      .map((f) => f.id);
    if (fields.length === 0) continue;
    const rows = await tx.query(
      `select 1 from tenant.record_links l
       join ${tableOf(from)} r on r.tenant_id = l.tenant_id and r.id = l.from_record_id
       where l.tenant_id = $1::uuid and l.to_record_id = $2::uuid
         and l.field_id in (select jsonb_array_elements_text($3::jsonb)::uuid)
         and l.from_type_id = $4::uuid
         and r.type_id = $4::uuid and r.deleted_at is null
       limit 1`,
      [tx.tenantId, id, fieldList(fields), from.id],
    );
    if (rows.length > 0) throw new RecordTypeMovingError(type.id);
  }
}

// ---------- delete rules (design D9; section 4.2, "System writes") ----------

/** What the system writes of the delete rules work with: no policy (design section 4.2). */
export interface SystemWriteContext {
  db: TenantDb;
  /** The published schema of the tenant. */
  schema: SchemaView;
  /** The clock of `updated_at` and `deleted_at`; default the real time. */
  now?: () => Date;
  /** How each change is committed; default `commitChange(db, change)`. */
  commit?: <T>(change: Change<T>) => Promise<T>;
  /** The request id of the system actor, `<job name>:<delivery id>`; default the job name. */
  requestId?: string;
}

export interface DeleteRulesInput {
  /** The type of the deleted record. */
  typeId: string;
  /** The deleted record. */
  recordId: string;
  /** The most pointing records handled by this call: 1 to `DELETE_RULES_LIMIT_MAX`. */
  limit: number;
}

export interface DeleteRulesResult {
  /** The pointing records handled by this call (changed, pruned or found changed meanwhile). */
  handled: number;
  /** True when more pointing records were found than `limit`: call again. */
  more: boolean;
}

export const DELETE_RULES_LIMIT_MAX = 1000;
/** The request id of the system actor when none is given: the name of the job. */
const DELETE_RULES_REQUEST = 'records.links.apply';
/** How often a pointing record that changed between the plan and its write is planned again. */
const REPLANS = 3;

type RawRow = Parameters<typeof toRow>[1];

/** A pointing type and its `reference` and `multiReference` fields that target the deleted type. */
interface Pointing {
  from: RecordTypeDef;
  fields: FieldDef[];
}
/** The deleted record. */
interface Target {
  typeId: string;
  recordId: string;
}
/** What the rule does to one pointing record, judged on its stored row. */
type Plan =
  | { kind: 'none' }
  | { kind: 'prune'; fields: string[] }
  | { kind: 'clear'; fields: string[] }
  | { kind: 'delete' };
interface System {
  db: TenantDb;
  schema: SchemaView;
  now: () => Date;
  commit: <T>(change: Change<T>) => Promise<T>;
  actor: Actor;
}
interface Saved {
  version: number;
  changes: Changes;
}

/** Thrown inside a write whose pointing record no longer has the plan it was written for. */
class Replan extends Error {
  constructor() {
    super('the pointing record changed since it was read');
    this.name = 'Replan';
  }
}

/** The `reference` and `multiReference` fields of `from` that point at the type `typeId`. */
function fieldsTargeting(from: RecordTypeDef, typeId: string): FieldDef[] {
  return from.fields.filter((f) => LINK_TYPES.has(f.type) && f.targetTypeId === typeId);
}

/** True when a `reference` or `multiReference` field of `schema` points at the type `typeId`. */
export function isLinkTarget(schema: SchemaView, typeId: string): boolean {
  return schema.types.some((t) => fieldsTargeting(t, typeId).length > 0);
}

/** A stored link value without the id `target`: an empty list becomes no value. */
function withoutId(value: FieldValue | null, target: string): FieldValue | null {
  if (typeof value === 'string') return value === target ? null : value;
  if (Array.isArray(value)) {
    const left = (value as unknown[]).filter((v) => v !== target);
    return left.length > 0 ? (left as FieldValue) : null;
  }
  return value;
}

const fieldList = (ids: readonly string[]): string => JSON.stringify(ids);

/** The live row of record `id` of `from`; locked for the transaction when `lock` is set. */
async function liveRow(
  tx: SqlRunner,
  from: RecordTypeDef,
  id: string,
  lock: boolean,
): Promise<RawRow | null> {
  const [raw] = await tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(from)} from ${tableOf(from)} r
     where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null
     ${lock ? 'for update of r' : ''}`,
    [from.id, id],
  );
  return raw ?? null;
}

/**
 * The plan for record `id` on its stored row `raw` (design D9): no live row, nothing; no field of
 * `p` that still holds the deleted id, prune the link rows that say otherwise; a holding field
 * with `cascade` and the record not protected by a `block` field, delete it; otherwise empty the
 * holding fields.
 */
async function planOf(
  tx: TenantWriteTx,
  schema: SchemaView,
  p: Pointing,
  id: string,
  target: Target,
  raw: RawRow | null,
): Promise<Plan> {
  if (!raw) return { kind: 'none' };
  const vals: Values = raw.vals ?? {};
  const holding = p.fields.filter((f) => idsOf(vals[f.id] ?? null).includes(target.recordId));
  if (holding.length === 0) {
    const rows = await tx.query<{ field_id: string }>(
      `select field_id::text as field_id from tenant.record_links
       where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid
         and to_record_id = $4::uuid
         and field_id in (select jsonb_array_elements_text($5::jsonb)::uuid)
       order by field_id`,
      [tx.tenantId, p.from.id, id, target.recordId, fieldList(p.fields.map((f) => f.id))],
    );
    return rows.length > 0
      ? { kind: 'prune', fields: rows.map((r) => r.field_id) }
      : { kind: 'none' };
  }
  const cascade = holding.some((f) => f.onDelete === 'cascade');
  if (cascade && !(await blockedBy(tx, schema, p.from, id))) return { kind: 'delete' };
  return { kind: 'clear', fields: holding.map((f) => f.id) };
}

const samePlan = (a: Plan, b: Plan): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Locks record `id`, plans again on the locked row and refuses (`Replan`) unless it is `wanted`. */
async function lockedRow(
  tx: TenantWriteTx,
  sys: System,
  p: Pointing,
  id: string,
  target: Target,
  wanted: Plan,
): Promise<RawRow> {
  const raw = await liveRow(tx, p.from, id, true);
  const plan = await planOf(tx, sys.schema, p, id, target, raw);
  if (!raw || !samePlan(plan, wanted)) throw new Replan();
  return raw;
}

/**
 * `SET` items that store `patch` (field id to stored link value or null) and the computed values
 * `computed` (design part-07 4.7) on a row of `type`.
 */
function linkSets(
  type: RecordTypeDef,
  patch: Record<string, FieldValue | null>,
  params: unknown[],
  computed: Record<string, FieldValue | null> = {},
): string[] {
  // Link fields are never long text, so the layout does not matter.
  const { columns, json, jsonColumn } = rowValues(type, patch, false);
  const sets = columnSets(columns, params);
  sets.push(...computedSets(type, computed, params, json));
  if (Object.keys(json).length > 0) {
    // As `update` writes a patch: a key whose value is null is removed.
    params.push(JSON.stringify(json));
    sets.push(`${jsonColumn} = jsonb_strip_nulls(r.${jsonColumn} || $${params.length}::jsonb)`);
  }
  return sets;
}

/** Writes the locked live row of record `id` at version `expected`; `Replan` when it moved on. */
async function writeRow(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  expected: number,
  sets: string[],
  params: unknown[],
): Promise<RawRow> {
  const base = params.length;
  const [raw] = await tx.query<RawRow & Record<string, unknown>>(
    `update ${tableOf(type)} as r set ${sets.join(', ')}
     where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
       and r.deleted_at is null and r.version = $${base + 3}::int
     returning ${rowColumns(type)}`,
    [...params, type.id, id, expected],
  );
  if (!raw) throw new Replan();
  return raw;
}

/** The history row of a system write: no actor, the deleted record as its cause. */
function systemVersion(
  type: RecordTypeDef,
  id: string,
  version: number,
  action: 'update' | 'delete',
  changes: Changes,
  target: Target,
): VersionRow {
  const cause: HistoryCause = { kind: 'link', typeId: target.typeId, recordId: target.recordId };
  return {
    typeId: type.id,
    recordId: id,
    version,
    action,
    changes,
    cause,
    actorUserId: null,
    actorStaffId: null,
  };
}

const noCheck = async (): Promise<void> => {};

/** `clear`: removes the deleted id from the fields of `plan` of one pointing record. */
function clearChange(
  sys: System,
  p: Pointing,
  id: string,
  target: Target,
  plan: Plan & { kind: 'clear' },
): Change<Saved> {
  return {
    actor: sys.actor,
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: async () => refuseWhileMoving(p.from),
    validate: noCheck,
    apply: async (tx) => {
      const before = await lockedRow(tx, sys, p, id, target, plan);
      const vals: Values = before.vals ?? {};
      const changes: Changes = {};
      const patch: Record<string, FieldValue | null> = {};
      for (const fieldId of plan.fields) {
        const was = vals[fieldId] ?? null;
        const next = withoutId(was, target.recordId);
        changes[fieldId] = [was, next];
        patch[fieldId] = next;
      }
      const at = sys.now().toISOString();
      // A `save` field that reads a cleared reference is computed again on the new row.
      const computed = hasStored(sys.schema, p.from)
        ? changedComputed(
            vals,
            computeStored(sys, p.from, systemRow(p.from, before, patch, at), { system: true }),
          )
        : {};
      for (const [fieldId, value] of Object.entries(computed)) {
        changes[fieldId] = [vals[fieldId] ?? null, value];
      }
      const params: unknown[] = [at];
      const sets = [
        'updated_at = $1::timestamptz',
        'updated_by = null',
        'version = r.version + 1',
        ...linkSets(p.from, patch, params, computed),
      ];
      const raw = await writeRow(tx, p.from, id, Number(before.version), sets, params);
      const version = Number(raw.version);
      await afterSave(
        tx,
        p.from,
        id,
        raw,
        changes,
        systemVersion(p.from, id, version, 'update', changes, target),
      );
      // A link row to the deleted record of another field of `p` that no longer holds it is
      // stale: it goes with this write, so no row to the deleted record is left.
      await tx.query(
        `delete from tenant.record_links
         where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid
           and to_record_id = $4::uuid
           and field_id in (select jsonb_array_elements_text($5::jsonb)::uuid)`,
        [tx.tenantId, p.from.id, id, target.recordId, fieldList(p.fields.map((f) => f.id))],
      );
      return { version, changes };
    },
    audit: (w) => ({ typeId: p.from.id, version: w.version, changes: w.changes as never }),
    events: (w) => [
      { topic: 'record.updated', payload: { typeId: p.from.id, id, version: w.version } },
    ],
  };
}

/** `cascade`: deletes one pointing record, with the version rise of `remove`. */
function deleteChange(
  sys: System,
  p: Pointing,
  id: string,
  target: Target,
  plan: Plan & { kind: 'delete' },
): Change<Saved> {
  return {
    actor: sys.actor,
    action: 'record.delete',
    object: { kind: 'record', id },
    authorize: async () => refuseWhileMoving(p.from),
    validate: noCheck,
    apply: async (tx) => {
      const before = await lockedRow(tx, sys, p, id, target, plan);
      const sets = [
        'deleted_at = $1::timestamptz',
        'updated_at = $1::timestamptz',
        'updated_by = null',
        'version = r.version + 1',
      ];
      const params: unknown[] = [sys.now().toISOString()];
      const raw = await writeRow(tx, p.from, id, Number(before.version), sets, params);
      const version = Number(raw.version);
      await afterRemove(tx, p.from, id, systemVersion(p.from, id, version, 'delete', {}, target));
      return { version, changes: {} };
    },
    audit: (w) => ({ typeId: p.from.id, version: w.version, changes: {} }),
    events: (w) => [
      { topic: 'record.deleted', payload: { typeId: p.from.id, id, version: w.version } },
    ],
  };
}

/** A stale link: deletes the link rows of `plan` and leaves the record as it is. */
function pruneChange(
  sys: System,
  p: Pointing,
  id: string,
  target: Target,
  plan: Plan & { kind: 'prune' },
): Change<number> {
  return {
    actor: sys.actor,
    action: 'records.link.prune',
    object: { kind: 'record', id },
    authorize: noCheck,
    validate: noCheck,
    apply: async (tx) => {
      await lockedRow(tx, sys, p, id, target, plan);
      const rows = await tx.query(
        `delete from tenant.record_links
         where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid
           and to_record_id = $4::uuid
           and field_id in (select jsonb_array_elements_text($5::jsonb)::uuid)
         returning 1`,
        [tx.tenantId, p.from.id, id, target.recordId, fieldList(plan.fields)],
      );
      return rows.length;
    },
    audit: (removed) => ({
      typeId: p.from.id,
      fields: plan.fields,
      targetTypeId: target.typeId,
      targetId: target.recordId,
      removed,
    }),
    events: () => [
      {
        topic: 'records.link.pruned',
        payload: { typeId: p.from.id, id, targetTypeId: target.typeId, targetId: target.recordId },
      },
    ],
  };
}

/**
 * Carries out the rule for one pointing record: plans on a read of its row, then commits the one
 * system write of that plan, which locks the row and plans again; when the row changed meanwhile
 * the write is rolled back and the record planned again.
 */
async function applyRule(sys: System, p: Pointing, id: string, target: Target): Promise<void> {
  for (let n = 0; n < REPLANS; n++) {
    const plan = await sys.db.read(async (tx) =>
      planOf(tx, sys.schema, p, id, target, await liveRow(tx, p.from, id, false)),
    );
    if (plan.kind === 'none') return;
    try {
      if (plan.kind === 'clear') await sys.commit(clearChange(sys, p, id, target, plan));
      else if (plan.kind === 'delete') await sys.commit(deleteChange(sys, p, id, target, plan));
      else await sys.commit(pruneChange(sys, p, id, target, plan));
      return;
    } catch (error) {
      if (!(error instanceof Replan)) throw error;
    }
  }
  throw new Error('applyDeleteRules: a pointing record kept changing while it was written');
}

/**
 * Applies the delete rules of the fields that pointed at the deleted record `recordId` of
 * `typeId` (design D9): finds up to `limit` live records that point at it, through the link rows,
 * by a `reference` or `multiReference` field of `schema` targeting `typeId`, and makes one system
 * write for each: `clear` empties the field (a `multiReference` loses the id, and an empty list
 * becomes no value), `cascade` deletes the pointing record unless a `block` field protects it,
 * in which case its field is emptied instead. A link row whose stored value no longer holds the
 * id is pruned and the record left alone.
 *
 * Each write is a `Change` of its own through `commit`, with the system actor (no user, no
 * staff, request id `requestId`) and no policy: an audit row, an event and a history row whose
 * `cause` names the deleted record. A type or record of no record of the tenant, a record that is
 * not deleted and a type no field points at change nothing; calling it again once nothing is left
 * changes nothing either.
 */
export async function applyDeleteRules(
  ctx: SystemWriteContext,
  input: DeleteRulesInput,
): Promise<DeleteRulesResult> {
  const { typeId, recordId, limit } = input ?? ({} as DeleteRulesInput);
  if (!Number.isInteger(limit) || limit < 1 || limit > DELETE_RULES_LIMIT_MAX) {
    throw new RangeError(
      `applyDeleteRules: limit is a whole number, 1 to ${DELETE_RULES_LIMIT_MAX}`,
    );
  }
  const nothing: DeleteRulesResult = { handled: 0, more: false };
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return nothing;
  if (typeof recordId !== 'string' || !UUID.test(recordId)) return nothing;
  const type = ctx.schema.types.find((t) => t.id === typeId);
  const pointing = ctx.schema.types
    .map((from): Pointing => ({ from, fields: fieldsTargeting(from, typeId) }))
    .filter((p) => p.fields.length > 0);
  if (!type || pointing.length === 0) return nothing;

  const target: Target = { typeId, recordId };
  const found = await ctx.db.read(async (tx) => {
    // Only a deleted record of this tenant has rules to apply.
    const gone = await tx.query(
      `select 1 from ${tableOf(type)} r
       where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is not null`,
      [typeId, recordId],
    );
    const out: { p: Pointing; id: string }[] = [];
    if (gone.length === 0) return out;
    for (const p of pointing) {
      if (out.length > limit) break;
      const rows = await tx.query<{ id: string }>(
        `select l.from_record_id::text as id
         from tenant.record_links l
         join ${tableOf(p.from)} r on r.tenant_id = l.tenant_id and r.id = l.from_record_id
         where l.tenant_id = $1::uuid and l.to_record_id = $2::uuid and l.from_type_id = $3::uuid
           and l.field_id in (select jsonb_array_elements_text($4::jsonb)::uuid)
           and r.type_id = $3::uuid and r.deleted_at is null
         group by l.from_record_id
         order by l.from_record_id
         limit $5::int`,
        [
          tx.tenantId,
          recordId,
          p.from.id,
          fieldList(p.fields.map((f) => f.id)),
          limit + 1 - out.length,
        ],
      );
      for (const row of rows) out.push({ p, id: row.id });
    }
    return out;
  });

  const db = ctx.db;
  const sys: System = {
    db,
    schema: ctx.schema,
    now: ctx.now ?? (() => new Date()),
    commit: ctx.commit ?? ((change) => commitChange(db, change)),
    actor: { userId: null, staffId: null, requestId: ctx.requestId ?? DELETE_RULES_REQUEST },
  };
  const page = found.slice(0, limit);
  for (const { p, id } of page) await applyRule(sys, p, id, target);
  return { handled: page.length, more: found.length > limit };
}
