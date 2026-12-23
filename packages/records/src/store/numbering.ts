// Automatic numbers (docs/design/part-03.md D11, sections 3.1 and 4.2). A `text` field with
// `autoNumber: { prefix?, digits? }` gets its value from the store: `create` takes the next value
// of the field's counter row in `tenant.record_counters` in its own transaction and stores
// `prefix` plus the number padded with zeros to `digits` (default 5). A value sent for such a
// field is dropped on create and on update, like the value of a locked field. The job
// `records.number.fill` numbers the records that exist without a value, oldest first.
//
// The counter row is one row per tenant and field; the upsert that takes a number locks it until
// the transaction ends, so two creates never get the same number, and a create that is rolled
// back gives its number back. Numbers are not promised to be gap-free.
//
// A field whose `autoNumber` has a `pattern` (docs/design/part-07.md 2.27, 4.7) counts per field
// and scope in `tenant.record_counter_scopes` instead, with the same statement: the scope is
// `<period>|<per>`, the year or month of the record's date that the pattern names and the stored
// value of `perFieldId`. Only the date parts and the counter reach the number.
import { type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import type { FieldDef, HistoryCause, RecordTypeDef, SchemaView, Values } from '../contract.ts';
import { formatPattern, parsePattern, patternPeriod } from '../model/pattern.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { afterSave, type WriteChanges } from './after-write.ts';
import {
  changedComputed,
  computedSets,
  computeStored,
  hasStored,
  systemRow,
  txTime,
} from './computed.ts';
import { rowColumns, tableOf, type toRow, UUID } from './get.ts';
import type { SystemWriteContext } from './links.ts';
import { NUMBER_FILL_JOB } from './unique.ts';

export { NUMBER_FILL_JOB };
/** The most records one call of `fillNumbers` numbers. */
export const NUMBER_PAGE_MAX = 500;
/** The digits of a number when the field names none. */
export const NUMBER_DIGITS_DEFAULT = 5;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const NUMBER_REQUEST = NUMBER_FILL_JOB;
type RawRow = Parameters<typeof toRow>[1];

/** A field whose value the store gives: `text` with the option `autoNumber`. */
export const isNumbered = (field: FieldDef): boolean =>
  field.type === 'text' && field.autoNumber !== undefined && field.autoNumber !== null;

/** The fields of `type` that are numbered by the store. */
export const numberedFields = (type: RecordTypeDef): FieldDef[] => type.fields.filter(isNumbered);

/** `values` without the keys of the numbered fields of `type`: a sent number is dropped. */
export function dropNumbered<T>(type: RecordTypeDef, values: T): T {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return values;
  const numbered = new Set(numberedFields(type).map((f) => f.id));
  if (numbered.size === 0) return values;
  return Object.fromEntries(
    Object.entries(values as Record<string, unknown>).filter(([id]) => !numbered.has(id)),
  ) as T;
}

/**
 * `type` as validation of a create sees it: a numbered field is never required of the caller,
 * since the store gives its value after validation.
 */
export function withoutNumberedRequired(type: RecordTypeDef): RecordTypeDef {
  if (!type.fields.some((f) => isNumbered(f) && f.required)) return type;
  return {
    ...type,
    fields: type.fields.map((f) => (isNumbered(f) && f.required ? { ...f, required: false } : f)),
  };
}

/** The stored number: the prefix and `n` padded with zeros to the digits of the option. */
export function formatNumber(field: FieldDef, n: number): string {
  const { prefix, digits } = field.autoNumber ?? {};
  return (prefix ?? '') + String(n).padStart(digits ?? NUMBER_DIGITS_DEFAULT, '0');
}

/** Takes the next number of `field` from its counter row; the row is locked until the end. */
async function nextNumber(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
): Promise<string> {
  const [row] = await tx.query<{ n: string }>(
    `insert into tenant.record_counters (tenant_id, field_id, type_id, next_value)
     values ($1::uuid, $2::uuid, $3::uuid, 2)
     on conflict (tenant_id, field_id) do update
       set next_value = tenant.record_counters.next_value + 1
     returning (next_value - 1)::text as n`,
    [tx.tenantId, field.id, type.id],
  );
  if (!row) throw new Error('record counter returned no value');
  return formatNumber(field, Number(row.n));
}

// ---------- patterns (docs/design/part-07.md 2.27, 4.7) ----------

/** A numbered field whose number follows `autoNumber.pattern`. */
export const hasPattern = (field: FieldDef): boolean =>
  isNumbered(field) && typeof field.autoNumber?.pattern === 'string';

/** The record a pattern number is taken for: its type, its values and when it was created. */
export interface PatternRow {
  typeId: string;
  /** The values by field id, after defaults: `dateFieldId` and `perFieldId` are read here. */
  values: Readonly<Record<string, unknown>>;
  /** The creation time (ISO, UTC); the transaction's time when absent (a create). */
  createdAt?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}/;
const SCOPE_ID = /^(?=.{1,64}$)[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;

/** The day (`YYYY-MM-DD`, UTC) a pattern number of `row` is dated: `dateFieldId`, or creation. */
async function patternDay(tx: TenantWriteTx, field: FieldDef, row: PatternRow): Promise<string> {
  const dateFieldId = field.autoNumber?.dateFieldId;
  const dated = dateFieldId === undefined ? undefined : row.values[dateFieldId];
  if (typeof dated === 'string' && DAY.test(dated)) return dated.slice(0, 10);
  const created = row.createdAt ?? (await txTime(tx));
  return new Date(created).toISOString().slice(0, 10);
}

/**
 * The next number of `field` by its pattern for `row` (design part-07 4.7), taken in `tx`: the
 * counter of the scope `<period>|<per>` (period `YYYY-MM` for `{MM}`, `YYYY` for `{YYYY}` or
 * `{YY}`, else empty; per the stored option id or record id of `perFieldId`, else empty) is the
 * upsert of T03 on `tenant.record_counter_scopes`, whose row stays locked until `tx` ends: two
 * saves never get one number, and a save rolled back gives its number back.
 */
export async function nextPatternNumber(
  tx: TenantWriteTx,
  field: FieldDef,
  row: PatternRow,
): Promise<string> {
  const pattern = parsePattern(field.autoNumber?.pattern);
  if (!pattern) throw new Error(`field ${field.key} has no valid number pattern`);
  const day = await patternDay(tx, field, row);
  const perFieldId = field.autoNumber?.perFieldId;
  const per = perFieldId === undefined ? undefined : row.values[perFieldId];
  // An option id or a record id; anything else (never stored for a sound schema) counts as none.
  const scope = `${patternPeriod(pattern, day)}|${typeof per === 'string' && SCOPE_ID.test(per) ? per : ''}`;
  const [counter] = await tx.query<{ n: string }>(
    `insert into tenant.record_counter_scopes (tenant_id, field_id, scope, type_id, next_value)
     values ($1::uuid, $2::uuid, $3::text, $4::uuid, 2)
     on conflict (tenant_id, field_id, scope) do update
       set next_value = tenant.record_counter_scopes.next_value + 1
     returning (next_value - 1)::text as n`,
    [tx.tenantId, field.id, scope, row.typeId],
  );
  if (!counter) throw new Error('record counter returned no value');
  return formatPattern(pattern, day, Number(counter.n));
}

/** The next number of `field` for `row`: by its pattern, or T03's counter. */
const numberOf = (tx: TenantWriteTx, type: RecordTypeDef, field: FieldDef, row: PatternRow) =>
  hasPattern(field) ? nextPatternNumber(tx, field, row) : nextNumber(tx, type, field);

/**
 * `values` of a create with the next number of every numbered field of `type` (design D11), taken
 * in the create's own transaction `tx`. A type without such a field changes nothing. A field with
 * a pattern is numbered by `nextPatternNumber` on `values` (after defaults), the others by T03's
 * counter.
 */
export async function assignNumbers<V extends Record<string, unknown>>(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: V,
): Promise<V> {
  const out: Record<string, unknown> = { ...values };
  // Field id order, so two creates of one type lock their counters in the same order.
  for (const field of numberedFields(type).sort((a, b) => a.id.localeCompare(b.id))) {
    out[field.id] = await numberOf(tx, type, field, { typeId: type.id, values });
  }
  return out as V;
}

// ---------- the fill (design 4.2, 4.6) ----------

export interface FillNumbersInput {
  fieldId: string;
  /** Records per page: 1 to `NUMBER_PAGE_MAX`. */
  limit: number;
}

export interface FillNumbersResult {
  /** The records this call numbered. */
  handled: number;
  /** True when records without a number were left: call again. */
  more: boolean;
}

/** The field of `fieldId` in `schema` with its type, when it is still numbered. */
function numberedOf(
  schema: SchemaView,
  fieldId: string,
): { type: RecordTypeDef; field: FieldDef } | null {
  for (const type of schema.types) {
    const field = type.fields.find((f) => f.id === fieldId);
    if (field) return isNumbered(field) ? { type, field } : null;
  }
  return null;
}

/** Thrown inside a write whose record was numbered, changed or deleted since it was read. */
class Skip extends Error {
  constructor() {
    super('the record no longer lacks a number');
    this.name = 'Skip';
  }
}

interface Numbered {
  version: number;
  changes: WriteChanges;
}

/** The one system write of the fill: record `id` gets the next number of `field`. */
function numberChange(
  ctx: SystemWriteContext & { db: TenantDb },
  actor: Change<unknown>['actor'],
  type: RecordTypeDef,
  field: FieldDef,
  id: string,
): Change<Numbered> {
  const now = ctx.now ?? (() => new Date());
  return {
    actor,
    action: 'record.update',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [before] = await tx.query<RawRow & Record<string, unknown>>(
        `select ${rowColumns(type)} from ${tableOf(type)} r
         where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null
         for update of r`,
        [type.id, id],
      );
      const was = before?.vals?.[field.id];
      if (!before || (was !== undefined && was !== null && was !== '')) throw new Skip();
      const value = await numberOf(tx, type, field, {
        typeId: type.id,
        values: before.vals ?? {},
        createdAt: before.created_at,
      });
      const at = now().toISOString();
      // A `save` field that reads the number is computed again on the new row (design part-07
      // 4.7), and written in this change.
      const stored: Values = before.vals ?? {};
      const computed = hasStored(ctx.schema, type)
        ? changedComputed(
            stored,
            computeStored(
              { schema: ctx.schema, now, actor },
              type,
              systemRow(type, before, { [field.id]: value }, at),
              { system: true },
            ),
          )
        : {};
      const params: unknown[] = [at];
      const sets = ['updated_at = $1::timestamptz', 'updated_by = null', 'version = r.version + 1'];
      const json: Record<string, unknown> = {};
      const column = type.storage === 'table' ? field.column : undefined;
      if (column !== undefined) {
        if (!IDENT.test(column)) throw new Error(`field ${field.key} names no valid column`);
        params.push(value);
        sets.push(`${column} = $${params.length}::text`);
      } else {
        json[field.id] = value;
      }
      sets.push(...computedSets(type, computed, params, json));
      if (Object.keys(json).length > 0) {
        const data = type.storage === 'json' ? 'data' : 'extra';
        params.push(JSON.stringify(json));
        sets.push(`${data} = jsonb_strip_nulls(r.${data} || $${params.length}::jsonb)`);
      }
      const base = params.length;
      const [raw] = await tx.query<{ version: number; vals: Values | null }>(
        `update ${tableOf(type)} as r set ${sets.join(', ')}
         where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
           and r.deleted_at is null and r.version = $${base + 3}::int
         returning ${rowColumns(type)}`,
        [...params, type.id, id, Number(before.version)],
      );
      if (!raw) throw new Skip();
      const version = Number(raw.version);
      const changes: WriteChanges = { [field.id]: [null, value] };
      for (const [fieldId, next] of Object.entries(computed)) {
        changes[fieldId] = [stored[fieldId] ?? null, next];
      }
      const cause: HistoryCause = { kind: 'number' };
      await afterSave(tx, type, id, raw, changes, {
        typeId: type.id,
        recordId: id,
        version,
        action: 'update',
        changes,
        cause,
        actorUserId: null,
        actorStaffId: null,
      });
      return { version, changes };
    },
    audit: (w) => ({ typeId: type.id, version: w.version, changes: w.changes as never }),
    events: (w) => [
      { topic: 'record.updated', payload: { typeId: type.id, id, version: w.version } },
    ],
  };
}

/**
 * One page of the fill of numbered field `fieldId` (design D11, 4.6), a system write without a
 * policy: up to `limit` live records of the field's type without a value of it, oldest first
 * (`created_at`, `id`), each get the next number of the field's counter through a `Change` of its
 * own (system actor, audit row, event `record.updated`, history row whose `cause` is
 * `{ kind: 'number' }`, the after-write steps of `update`). A field that is gone or no longer
 * numbered, and a call that finds no record without a number, change nothing; a record numbered
 * or deleted meanwhile is left alone. `more` is true when records without a number were left.
 * A field with a pattern numbers each record by the pattern, dated by its `dateFieldId` value or
 * its creation day; records that have a number keep it (design part-07 4.7).
 */
export async function fillNumbers(
  ctx: SystemWriteContext,
  input: FillNumbersInput,
): Promise<FillNumbersResult> {
  const { fieldId, limit } = input ?? ({} as FillNumbersInput);
  if (!Number.isInteger(limit) || limit < 1 || limit > NUMBER_PAGE_MAX) {
    throw new RangeError(`fillNumbers: limit is a whole number, 1 to ${NUMBER_PAGE_MAX}`);
  }
  const nothing: FillNumbersResult = { handled: 0, more: false };
  if (typeof fieldId !== 'string' || !UUID.test(fieldId)) return nothing;
  const target = numberedOf(ctx.schema, fieldId);
  if (!target) return nothing;
  const { type, field } = target;
  const { db } = ctx;
  const found = await db.read(async (tx) => {
    const value = fieldSql(type, field.id).sql;
    const rows = await tx.query<{ id: string }>(
      `select r.id::text as id from ${tableOf(type)} r
       where r.type_id = $1::uuid and r.deleted_at is null
         and (${value} is null or ${value} = '')
       order by r.created_at, r.id
       limit $2::int`,
      [type.id, limit + 1],
    );
    return rows.map((r) => r.id);
  });
  const commit = ctx.commit ?? ((change) => commitChange(db, change));
  const actor = { userId: null, staffId: null, requestId: ctx.requestId ?? NUMBER_REQUEST };
  let handled = 0;
  for (const id of found.slice(0, limit)) {
    try {
      await commit(numberChange(ctx, actor, type, field, id));
      handled++;
    } catch (error) {
      if (!(error instanceof Skip)) throw error;
    }
  }
  return { handled, more: found.length > limit };
}
