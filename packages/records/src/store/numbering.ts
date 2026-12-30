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
//
// When `perFieldId` is a `legalEntity` field (docs/design/part-14.md 4.6) the entity is read in the
// same transaction: a number without a date is dated by the entity's own calendar day, `{ENTITY}`
// prints its code, and `{FY}` or `{FYY}` count and print its fiscal year (scope `FY<label>|<id>`).
// A pattern with one of these tokens numbers no record without an entity.
//
// A field with `at: 'post'` (docs/design/part-15.md D8), the number of a document, is numbered by
// `takePostingNumber` of store/documents.ts alone: `create` gives it no value and the fill never
// touches it. Nor does the fill touch a document that is not a draft, or a line of one.
import {
  type Change,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { fiscalYearOf, localDay } from '@erp/money';
import type { FieldDef, HistoryCause, RecordTypeDef, SchemaView, Values } from '../contract.ts';
import {
  formatPattern,
  type NumberPattern,
  parsePattern,
  patternNeedsEntity,
  patternPeriod,
} from '../model/pattern.ts';
import { isSystemField, writtenOnce } from '../model/typed-tables.ts';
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
import { canBeFixed, lockDrafts, lockWithParents, notFixed } from './document-locks.ts';
import type { DaySpan } from './document-state.ts';
import { entitiesIn, type LegalEntity, lockEntitiesIn } from './entities.ts';
import { rowColumns, tableOf, UUID } from './get.ts';
import type { SystemWriteContext } from './links.ts';
import { databaseRefusal } from './system-fields.ts';
import { NUMBER_FILL_JOB } from './unique.ts';

export { NUMBER_FILL_JOB };
/** The most records one call of `fillNumbers` numbers. */
export const NUMBER_PAGE_MAX = 500;
/** The digits of a number when the field names none. */
export const NUMBER_DIGITS_DEFAULT = 5;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const NUMBER_REQUEST = NUMBER_FILL_JOB;

/** A field whose value the store gives: `text` with the option `autoNumber`. */
export const isNumbered = (field: FieldDef): boolean =>
  field.type === 'text' && field.autoNumber !== undefined && field.autoNumber !== null;

/** A numbered field whose number is taken when its document is posted, never before. */
export const numberedAtPosting = (field: FieldDef): boolean =>
  isNumbered(field) && field.autoNumber?.at === 'post';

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
  /**
   * The type of the field `perFieldId` names. A caller who leaves it out gets the UTC day of T07D
   * for a number without a date, also when that field is a `legalEntity` field; a pattern with
   * `{ENTITY}`, `{FY}` or `{FYY}` needs such a field, so it is dated by the entity either way.
   */
  perType?: FieldDef['type'];
}

/** The first and the last day a fiscal pattern takes: `fiscalYearOf` reaches a year further. */
const FISCAL_DAY_MIN = '0002-01-01';
const FISCAL_DAY_MAX = '9998-12-31';

/** A pattern that needs a legal entity was asked for a number of a record without one. */
export class NoEntity extends Error {
  constructor(field: FieldDef) {
    super(`the number pattern of field ${field.key} needs a legal entity, the record has none`);
    this.name = 'NoEntity';
  }
}

/** Whether a fiscal pattern takes a number of this day. */
const isFiscalDay = (day: string): boolean => day >= FISCAL_DAY_MIN && day <= FISCAL_DAY_MAX;

/**
 * The days whose numbers are counted in the period part `period` of a scope of `pattern`: what
 * `patternPeriod` makes of a day, the other way round. Null when the counter never restarts. A
 * fiscal period needs the month the company's fiscal year starts in, as `fiscalYearOf` takes it.
 */
export function periodDays(
  pattern: NumberPattern,
  period: string,
  fiscalYearStartMonth?: number,
): DaySpan | null {
  if (pattern.period === 'none') return null;
  if (pattern.period === 'month') return { first: `${period}-01`, months: 1 };
  if (pattern.period === 'year') return { first: `${period}-01-01`, months: 12 };
  if (fiscalYearStartMonth === undefined) throw new Error('a fiscal period needs a start month');
  // A fiscal year is named by the calendar year it ends in, so it holds the first of January of it.
  const { start } = fiscalYearOf(fiscalYearStartMonth, `${period.slice(2)}-01-01`);
  return { first: start, months: 12 };
}

const DAY = /^\d{4}-\d{2}-\d{2}/;
const SCOPE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The day (`YYYY-MM-DD`) a pattern number of `row` is dated: `dateFieldId`, or creation, in the time
 * zone of `entity` when the number is taken for one, else in UTC.
 */
async function patternDay(
  tx: TenantWriteTx,
  field: FieldDef,
  row: PatternRow,
  entity: LegalEntity | undefined,
): Promise<string> {
  const dateFieldId = field.autoNumber?.dateFieldId;
  const dated = dateFieldId === undefined ? undefined : row.values[dateFieldId];
  if (typeof dated === 'string' && DAY.test(dated)) return dated.slice(0, 10);
  const created = row.createdAt ?? (await txTime(tx));
  if (entity !== undefined) return localDay(new Date(created), entity.timeZone);
  return new Date(created).toISOString().slice(0, 10);
}

/**
 * The legal entity `row` is numbered for: the value of a `legalEntity` `perFieldId`, read in `tx`;
 * no statement for any other per field. A fiscal pattern locks the row (`lockEntitiesIn`), so its
 * fiscal year start does not change before the number is committed.
 */
async function entityOfRow(
  tx: TenantWriteTx,
  pattern: NumberPattern,
  row: PatternRow,
  per: unknown,
): Promise<LegalEntity | undefined> {
  if (row.perType !== 'legalEntity' && !patternNeedsEntity(pattern)) return undefined;
  if (typeof per !== 'string') return undefined;
  const read = pattern.period === 'fiscal' ? lockEntitiesIn : entitiesIn;
  return (await read(tx, [per])).get(per.toLowerCase());
}

/**
 * The next number of `field` by its pattern for `row` (design part-07 4.7), taken in `tx`: the
 * counter of the scope `<period>|<per>` (period `YYYY-MM` for `{MM}`, `YYYY` for `{YYYY}` or
 * `{YY}`, else empty; per the stored option id or record id of `perFieldId`, else empty) is the
 * upsert of T03 on `tenant.record_counter_scopes`, whose row stays locked until `tx` ends: two
 * saves never get one number, and a save rolled back gives its number back.
 *
 * With a `legalEntity` `perFieldId` that has a value, a number without a date is dated by the
 * entity's local day, and the period of `{FY}` or `{FYY}` is `FY<label>` (design part-14 4.6). A day
 * at the edge of the calendar has no fiscal year here: `ValidationError` `out_of_range` with an
 * empty path, because the date may come from a field the creator may not see.
 */
export async function nextPatternNumber(
  tx: TenantWriteTx,
  field: FieldDef,
  row: PatternRow,
): Promise<string> {
  const pattern = parsePattern(field.autoNumber?.pattern);
  if (!pattern) throw new Error(`field ${field.key} has no valid number pattern`);
  const perFieldId = field.autoNumber?.perFieldId;
  const per = perFieldId === undefined ? undefined : row.values[perFieldId];
  const entity = await entityOfRow(tx, pattern, row, per);
  if (entity === undefined && patternNeedsEntity(pattern)) throw new NoEntity(field);
  const day = await patternDay(tx, field, row, entity);
  let fiscalLabel: number | undefined;
  if (entity !== undefined && pattern.period === 'fiscal') {
    if (!isFiscalDay(day)) {
      throw new ValidationError([{ path: '', code: 'out_of_range' }]);
    }
    fiscalLabel = fiscalYearOf(entity.fiscalYearStartMonth, day).label;
  }
  const printed = entity && {
    code: entity.code,
    ...(fiscalLabel === undefined ? {} : { fiscalLabel }),
  };
  // An option id or a record id; anything else (never stored for a sound schema) counts as none.
  const scope = `${patternPeriod(pattern, day, printed)}|${typeof per === 'string' && SCOPE_ID.test(per) ? per : ''}`;
  const [counter] = await tx.query<{ n: string }>(
    `insert into tenant.record_counter_scopes (tenant_id, field_id, scope, type_id, next_value)
     values ($1::uuid, $2::uuid, $3::text, $4::uuid, 2)
     on conflict (tenant_id, field_id, scope) do update
       set next_value = tenant.record_counter_scopes.next_value + 1
     returning (next_value - 1)::text as n`,
    [tx.tenantId, field.id, scope, row.typeId],
  );
  if (!counter) throw new Error('record counter returned no value');
  return formatPattern(pattern, day, Number(counter.n), printed);
}

/** The type of the field that `autoNumber.perFieldId` of `field` names, as `PatternRow` takes it. */
function perTypeOf(type: RecordTypeDef, field: FieldDef): Pick<PatternRow, 'perType'> {
  const per = type.fields.find((f) => f.id === field.autoNumber?.perFieldId);
  return per === undefined ? {} : { perType: per.type };
}

/**
 * The next number of `field` for `row`: by its pattern, or T03's counter. The counter row stays
 * locked until `tx` ends.
 */
export const numberOf = (
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
  row: Omit<PatternRow, 'typeId' | 'perType'>,
) =>
  hasPattern(field)
    ? nextPatternNumber(tx, field, { ...row, typeId: type.id, ...perTypeOf(type, field) })
    : nextNumber(tx, type, field);

/**
 * `values` of a create with the next number of every numbered field of `type` (design D11), taken
 * in the create's own transaction `tx`. A type without such a field changes nothing. A field with
 * a pattern is numbered by `nextPatternNumber` on `values` (after defaults), the others by T03's
 * counter. A field with `at: 'post'` gets no value.
 */
export async function assignNumbers<V extends Record<string, unknown>>(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  values: V,
): Promise<V> {
  const out: Record<string, unknown> = { ...values };
  // Field id order, so two creates of one type lock their counters in the same order.
  const fields = numberedFields(type).filter((f) => !numberedAtPosting(f));
  for (const field of fields.sort((a, b) => a.id.localeCompare(b.id))) {
    out[field.id] = await numberOf(tx, type, field, { values });
  }
  return out as V;
}

/**
 * What `assignNumbers` refuses a create for, without taking a number (`checkWrite`): a fiscal
 * pattern dated by a field whose day is at the edge of the calendar. A number without a date is
 * dated by now, which is never there; the entity is given, because the pattern needs a `required`
 * field. A field numbered at the posting takes none here. `values`: the validated values, after
 * defaults.
 */
export function checkNumbers(type: RecordTypeDef, values: Readonly<Record<string, unknown>>): void {
  const taken = numberedFields(type).filter((f) => hasPattern(f) && !numberedAtPosting(f));
  for (const field of taken) {
    const { pattern, dateFieldId } = field.autoNumber ?? {};
    const dated = dateFieldId === undefined ? undefined : values[dateFieldId];
    if (typeof dated !== 'string' || !DAY.test(dated)) continue;
    if (parsePattern(pattern)?.period === 'fiscal' && !isFiscalDay(dated.slice(0, 10))) {
      throw new ValidationError([{ path: '', code: 'out_of_range' }]);
    }
  }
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
  /**
   * On the last page (`more` false) of a field whose pattern needs a legal entity: the live records
   * left without a number, because they have no entity or a day a fiscal pattern refuses. For a type
   * whose rows are written once (`history: false`), whatever the pattern: every live record without a
   * number, because none of them can be changed.
   */
  unnumbered?: number;
}

/**
 * The condition on row `r` that the pattern of `field` can number it, for a pattern that needs a
 * legal entity; null for every other field, whose records can all be numbered. The record has an
 * entity and, for a fiscal pattern, a day `nextPatternNumber` takes. A record without a date is
 * judged by its creation time in UTC, one day inside the limits: then the local day is within them
 * in every time zone.
 */
function numberableSql(type: RecordTypeDef, field: FieldDef): string | null {
  const pattern = hasPattern(field) ? parsePattern(field.autoNumber?.pattern) : null;
  if (pattern === null || !patternNeedsEntity(pattern)) return null;
  const { perFieldId, dateFieldId } = field.autoNumber ?? {};
  if (perFieldId === undefined) return 'false';
  const conditions = [
    `exists (select 1 from tenant.legal_entities e
              where e.tenant_id = r.tenant_id and e.id = ${fieldSql(type, perFieldId).sql})`,
  ];
  if (pattern.period === 'fiscal') {
    const created = `(r.created_at >= timestamptz '0002-01-02 00:00:00+00'
      and r.created_at < timestamptz '${FISCAL_DAY_MAX} 00:00:00+00')`;
    const date = dateFieldId === undefined ? null : fieldSql(type, dateFieldId).sql;
    conditions.push(
      date === null
        ? created
        : `case when ${date} is null then ${created}
             else ${date} between date '${FISCAL_DAY_MIN}' and date '${FISCAL_DAY_MAX}' end`,
    );
  }
  return `(${conditions.join(' and ')})`;
}

/**
 * The field of `fieldId` in `schema` with its type, when the fill still numbers it: never a field
 * with `at: 'post'`, nor any other system column, which only the system's own writes may set.
 */
function numberedOf(
  schema: SchemaView,
  fieldId: string,
): { type: RecordTypeDef; field: FieldDef } | null {
  for (const type of schema.types) {
    const field = type.fields.find((f) => f.id === fieldId);
    if (!field) continue;
    const left = !isNumbered(field) || numberedAtPosting(field) || isSystemField(type, field);
    return left ? null : { type, field };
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

/** True for a refusal of the guards: the document of the record was posted meanwhile. */
const fixedMeanwhile = (type: RecordTypeDef, error: unknown): boolean =>
  canBeFixed(type) &&
  databaseRefusal(type, error)?.issues.some((i) => i.code === 'document_posted') === true;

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
      const [before] = canBeFixed(type)
        ? await lockDrafts(tx, type, [id])
        : (await lockWithParents(tx, type, [id])).rows;
      const was = before?.vals?.[field.id];
      if (!before || (was !== undefined && was !== null && was !== '')) throw new Skip();
      const value = await numberOf(tx, type, field, {
        values: before.vals ?? {},
        createdAt: before.created_at,
      }).catch((error: unknown) => {
        // The record lost its entity, or got a day at the edge, since the page was read.
        throw error instanceof NoEntity || error instanceof ValidationError ? new Skip() : error;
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
      const [raw] = await tx
        .query<{ version: number; vals: Values | null }>(
          `update ${tableOf(type)} as r set ${sets.join(', ')}
         where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
           and r.deleted_at is null and r.version = $${base + 3}::int
         returning ${rowColumns(type)}`,
          [...params, type.id, id, Number(before.version)],
        )
        .catch((error: unknown) => {
          throw fixedMeanwhile(type, error) ? new Skip() : error;
        });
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

/** The live records of `type` without a value of `field`; `and` is one more condition over `r`. */
function countWithout(
  db: TenantDb,
  type: RecordTypeDef,
  field: FieldDef,
  and = '',
): Promise<number> {
  return db.read(async (tx) => {
    const value = fieldSql(type, field.id).sql;
    const [row] = await tx.query<{ n: number }>(
      `select count(*)::int as n from ${tableOf(type)} r
       where r.type_id = $1::uuid and r.deleted_at is null
         and (${value} is null or ${value} = '')${and}`,
      [type.id],
    );
    return Number(row?.n ?? 0);
  });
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
 * A pattern that needs a legal entity leaves out the records it cannot number (no entity, or a day
 * at the edge of the calendar): they are in no page, so `more` never waits for them, and the last
 * page counts them in `unnumbered`. A later fill numbers them once they can be numbered.
 * A document that is not a draft, and a line of one, is in no page and not counted; one posted after
 * the page was read is left alone. A field with `at: 'post'` ends the fill at once.
 * So does a type whose rows are written once, without a lock or a write; its live rows without a
 * number (made by the system, or before the field was numbered) are counted in `unnumbered`.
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
  if (writtenOnce(type)) return { ...nothing, unnumbered: await countWithout(db, type, field) };
  const numberable = numberableSql(type, field);
  const found = await db.read(async (tx) => {
    const value = fieldSql(type, field.id).sql;
    const rows = await tx.query<{ id: string }>(
      `select r.id::text as id from ${tableOf(type)} r
       where r.type_id = $1::uuid and r.deleted_at is null
         and (${value} is null or ${value} = '')${numberable === null ? '' : ` and ${numberable}`}${notFixed(type)}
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
  const more = found.length > limit;
  if (more || numberable === null) return { handled, more };
  const left = ` and ${numberable} is not true${notFixed(type)}`;
  return { handled, more, unnumbered: await countWithout(db, type, field, left) };
}
