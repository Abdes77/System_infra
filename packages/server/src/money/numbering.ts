// Counters of the numbered fields (design part 14, 4.6 "Counters"): an admin sees each counter with
// a sample of its next number and moves one forward, never back. A field without a pattern has one
// counter (`tenant.record_counters`, scope `''`), one with a pattern has one per scope
// `<period>|<per>` (`tenant.record_counter_scopes`); `@erp/records` takes the numbers from both and
// prints them, here too. Everything is judged by the published schema and the caller's effective
// policy: a type or field the caller may not see is not there, and a counter kept for a record is
// listed or raised only when the caller's own store returns that record. A counter of numbers taken
// at the posting (docs/design/part-15.md D8) is raised only as far as no gap opens (`refuseGap`).
// Server only; the procedures of `money.numbering.*` call these.
import { commitChange, type TenantDb, type TenantWriteTx, ValidationError } from '@erp/db';
import { fiscalYearOf, localDay } from '@erp/money';
import {
  allNumbersPrinted,
  type FieldDef,
  formatNumber,
  formatPattern,
  GET_MANY_IDS_MAX,
  hasPattern,
  hasPostedDocument,
  type NumberPattern,
  numberedAtPosting,
  type PatternEntity,
  parsePattern,
  patternNeedsEntity,
  patternPeriod,
  periodDays,
  type RecordTypeDef,
} from '@erp/records';
import { entitiesIn, type LegalEntity, listEntities, lockEntitiesIn } from '@erp/records/entities';
import { OPTION_ID } from '@erp/records/model';
import type { TenantContext } from '../middleware/context.ts';
import type { MoneyCallContext } from './entities.ts';

/** What the counters need of the caller: besides the money context, what the caller may see. */
export type NumberingContext = MoneyCallContext &
  Pick<TenantContext, 'schema' | 'policy' | 'store'>;

/** One counter as the API answers it (design 4.6). */
export interface Counter {
  typeId: string;
  fieldId: string;
  /** `''` for a field without a pattern, else `<period>|<per>`. */
  scope: string;
  nextValue: number;
  /** The text of the next number. */
  sample: string;
}
export interface CounterList {
  counters: Counter[];
  /** Whether a counter the caller may see was left out by a bound. */
  more: boolean;
}

/** The most counters one answer holds of one field, and in all. */
export const COUNTERS_PER_FIELD_MAX = 200;
export const COUNTERS_MAX = 1000;
/** The most counter rows read of one field, also when the caller may see few of their records. */
export const COUNTER_ROWS_SCANNED_MAX = 2000;
/** The highest `next` a caller may set. */
export const COUNTER_NEXT_MAX = 999_999_999_999;

/** A field the caller sees no counter of: unknown, malformed, hidden or not numbered, all alike. */
export class MoneyNumberFieldNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor() {
    super('numbered field not found');
    this.name = 'MoneyNumberFieldNotFound';
  }
}

// ---------- the numbered fields the caller may see ----------

interface PatternField {
  type: RecordTypeDef;
  field: FieldDef;
  pattern: NumberPattern;
  /** The field the pattern counts per. */
  per: FieldDef | undefined;
}
type NumberedField = PatternField | { type: RecordTypeDef; field: FieldDef; pattern: null };

/** `field` with its pattern, or null when the store takes no number for it. */
function numberedOf(type: RecordTypeDef, field: FieldDef): NumberedField | null {
  if (field.type !== 'text' || !field.autoNumber) return null;
  if (!hasPattern(field)) return { type, field, pattern: null };
  const pattern = parsePattern(field.autoNumber.pattern);
  const per = type.fields.find((f) => f.id === field.autoNumber?.perFieldId);
  if (!pattern || (patternNeedsEntity(pattern) && per?.type !== 'legalEntity')) return null;
  return { type, field, pattern, per };
}

/** The numbered fields of the types and fields the caller may see, in the order of the schema. */
function visibleFields(ctx: Pick<NumberingContext, 'schema' | 'policy'>): NumberedField[] {
  return ctx.schema.types.flatMap((type) => {
    const entry = Object.hasOwn(ctx.policy.types, type.id)
      ? ctx.policy.types[type.id]
      : ctx.policy.all;
    if (entry?.read?.allow !== true) return [];
    return type.fields
      .filter((field) => !entry.hidden.includes(field.id))
      .flatMap((field) => numberedOf(type, field) ?? []);
  });
}

// ---------- scopes ----------

/** The period part each kind of pattern counts by, read by JavaScript and PostgreSQL alike. */
const PERIOD_FORM: Record<NumberPattern['period'], string> = {
  none: '^$',
  year: '^(?!0000)[0-9]{4}$',
  month: '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$',
  fiscal: '^FY[0-9]{4}$',
};
/** A stored id: lower case, as the counter is keyed by it. */
const UUID_FORM = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const UUID = new RegExp(UUID_FORM);
/** The first and last day a fiscal pattern numbers (records.md §3.1). */
const FISCAL_DAYS = ['0002-01-01', '9998-12-31'] as const;

/** Whether a record can ever be numbered in the fiscal year `period` (`FY<label>`) of `entity`. */
function fiscalPeriodOf(entity: LegalEntity, period: string): boolean {
  const label = Number(period.slice(2));
  const [first, last] = FISCAL_DAYS.map((day) => fiscalYearOf(entity.fiscalYearStartMonth, day));
  return label >= (first?.label ?? 0) && label <= (last?.label ?? 0);
}

/** The option ids the store puts in a scope; any other counts as none. */
const optionIds = (per: FieldDef | undefined): string[] =>
  per?.type === 'choice'
    ? (per.options ?? []).map((o) => o.id).filter((id) => OPTION_ID.test(id))
    : [];
const countsRecords = (per: FieldDef | undefined): boolean => per?.type === 'reference';

/** What the pattern prints and counts by for `entity`: its code now, and its fiscal year. */
function printedFor(
  { pattern }: PatternField,
  entity: LegalEntity | undefined,
  fiscalLabel: number,
): PatternEntity | undefined {
  if (entity === undefined) return undefined;
  return { code: entity.code, ...(pattern.period === 'fiscal' ? { fiscalLabel } : {}) };
}

/** The scope a record of today is counted in, for `entity` in its own time zone. */
function currentScope(target: PatternField, now: Date, entity?: LegalEntity): string {
  const day = entity ? localDay(now, entity.timeZone) : now.toISOString().slice(0, 10);
  const label = entity ? fiscalYearOf(entity.fiscalYearStartMonth, day).label : 0;
  return `${patternPeriod(target.pattern, day, printedFor(target, entity, label))}|${entity?.id ?? ''}`;
}

/** The two parts of a scope; the period holds no `|`. */
function partsOf(scope: string): { period: string; per: string } {
  const at = scope.indexOf('|');
  return { period: scope.slice(0, at), per: scope.slice(at + 1) };
}

/** What a scope names that is still to be looked up. */
type ScopeNames =
  | { kind: 'nothing' }
  | { kind: 'entity'; id: string }
  | { kind: 'record'; typeId: string; id: string };

/** What `scope` names, or null when the present pattern of the field cannot produce it. */
function namedBy(target: NumberedField, scope: string): ScopeNames | null {
  if (target.pattern === null) return scope === '' ? { kind: 'nothing' } : null;
  if (!scope.includes('|')) return null;
  const { period, per } = partsOf(scope);
  if (!new RegExp(PERIOD_FORM[target.pattern.period]).test(period)) return null;
  if (per === '') return patternNeedsEntity(target.pattern) ? null : { kind: 'nothing' };
  if (optionIds(target.per).includes(per)) return { kind: 'nothing' };
  if (!UUID.test(per)) return null;
  if (target.per?.type === 'legalEntity') return { kind: 'entity', id: per };
  const typeId = countsRecords(target.per) ? target.per?.targetTypeId : undefined;
  return typeId === undefined ? null : { kind: 'record', typeId, id: per };
}

/** How the number `n` of the counter `scope` is printed: dated by its period, with the code now. */
function printerOf(
  target: NumberedField,
  scope: string,
  entity: LegalEntity | undefined,
): (n: number) => string {
  if (target.pattern === null) return (n) => formatNumber(target.field, n);
  const { pattern } = target;
  const { period } = partsOf(scope);
  const fiscal = pattern.period === 'fiscal';
  // The pattern prints no part of the day finer than its period.
  const day = fiscal ? '' : `${period}-01-01`.slice(0, 10);
  const printed = printedFor(target, entity, fiscal ? Number(period.slice(2)) : 0);
  return (n) => formatPattern(pattern, day, n, printed);
}

/** The counter of `scope` with its next number. */
function patternCounter(
  target: PatternField,
  scope: string,
  nextValue: number,
  entities: ReadonlyMap<string, LegalEntity>,
): Counter {
  return {
    typeId: target.type.id,
    fieldId: target.field.id,
    scope,
    nextValue,
    sample: printerOf(target, scope, entities.get(partsOf(scope).per))(nextValue),
  };
}

// ---------- the list ----------

/** Which records the caller's store returned, by type, for the whole of one answer. */
class ReadableRecords {
  private readonly known = new Map<string, boolean>();
  constructor(private readonly ctx: Pick<NumberingContext, 'schema' | 'store'>) {}

  /** The ids among `ids` whose record of type `typeId` the caller may read. */
  async among(typeId: string | undefined, ids: readonly string[]): Promise<Set<string>> {
    if (typeId === undefined || !this.ctx.schema.types.some((t) => t.id === typeId)) {
      return new Set();
    }
    const wanted = [...new Set(ids)];
    const unknown = wanted.filter((id) => !this.known.has(`${typeId}|${id}`));
    for (let i = 0; i < unknown.length; i += GET_MANY_IDS_MAX) {
      const slice = unknown.slice(i, i + GET_MANY_IDS_MAX);
      const found = new Set((await this.ctx.store.getMany(typeId, slice)).map((r) => r.id));
      for (const id of slice) this.known.set(`${typeId}|${id}`, found.has(id));
    }
    return new Set(wanted.filter((id) => this.known.get(`${typeId}|${id}`) === true));
  }
}

interface ScopeRow extends Record<string, unknown> {
  scope: string;
  period: string;
  per: string;
  next_value: string;
}

/**
 * The first `COUNTER_ROWS_SCANNED_MAX` counter rows of a field that its pattern can produce, by the
 * form of their period and the values `pers` their second part may have (for a reference: any id),
 * newest period first, then by that part. One statement: no index gives this order, so each
 * statement reads and sorts every counter of the field.
 */
function scopeRows(
  db: TenantDb,
  target: PatternField,
  pers: readonly string[],
): Promise<ScopeRow[]> {
  return db.read((tx) =>
    tx.query<ScopeRow>(
      `select scope, period, per, next_value
         from (select scope, next_value::text as next_value,
                      split_part(scope, '|', 1) collate "C" as period,
                      substr(scope, strpos(scope, '|') + 1) collate "C" as per
                 from tenant.record_counter_scopes
                where tenant_id = $1::uuid and field_id = $2::uuid
                  and strpos(scope, '|') > 0) c
        where period ~ $3 and (per = any($4::text[]) or ($5::boolean and per ~ $6))
        order by period desc, per
        limit ${COUNTER_ROWS_SCANNED_MAX}`,
      [
        tx.tenantId,
        target.field.id,
        PERIOD_FORM[target.pattern.period],
        pers,
        countsRecords(target.per),
        UUID_FORM,
      ],
    ),
  );
}

/**
 * The first `want` counters of a pattern field the caller may see: its rows, and with the next
 * value 1 the current scopes that have no row yet (of the field, or of each entity in use).
 */
async function patternCounters(
  ctx: NumberingContext,
  target: PatternField,
  want: number,
  known: { entities: ReadonlyMap<string, LegalEntity>; records: ReadableRecords; now: Date },
): Promise<Counter[]> {
  const { entities, records, now } = known;
  const perEntity = target.per?.type === 'legalEntity';
  const pers = [
    ...(patternNeedsEntity(target.pattern) ? [] : ['']),
    ...optionIds(target.per),
    ...(perEntity ? entities.keys() : []),
  ];

  const current =
    target.field.autoNumber?.perFieldId === undefined
      ? [currentScope(target, now)]
      : perEntity
        ? [...entities.values()]
            .filter((e) => e.archivedAt === null)
            .map((e) => currentScope(target, now, e))
        : [];
  const stored = await storedScopes(ctx.db, target.field.id, current);

  const found = await scopeRows(ctx.db, target, pers);
  const rows: ScopeRow[] = [];
  // Which records are readable is asked for as many rows as the answer needs, no more.
  for (let i = 0; i < found.length && rows.length < want; i += GET_MANY_IDS_MAX) {
    const page = found.slice(i, i + GET_MANY_IDS_MAX);
    const ids = countsRecords(target.per) ? page.map((r) => r.per).filter((per) => per !== '') : [];
    const readable = await records.among(target.per?.targetTypeId, ids);
    for (const row of page) {
      if (countsRecords(target.per) && row.per !== '' && !readable.has(row.per)) continue;
      const entity = entities.get(row.per);
      if (target.pattern.period === 'fiscal' && !(entity && fiscalPeriodOf(entity, row.period))) {
        continue;
      }
      rows.push(row);
    }
  }

  // The first `want` of both lists together are among the first `want` rows and all missing scopes.
  const listed = new Set([...stored, ...rows.map((r) => r.scope)]);
  const missing = current
    .filter((scope) => !listed.has(scope))
    .map((scope) => ({ scope, next_value: '1', ...partsOf(scope) }));
  const descending = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  return [...rows, ...missing]
    .sort((a, b) => descending(a.period, b.period) || descending(b.per, a.per))
    .slice(0, want)
    .map((row) => patternCounter(target, row.scope, Number(row.next_value), entities));
}

/** The scopes among `scopes` the field has a row of. */
async function storedScopes(
  db: TenantDb,
  fieldId: string,
  scopes: readonly string[],
): Promise<string[]> {
  if (scopes.length === 0) return [];
  const rows = await db.read((tx) =>
    tx.query<{ scope: string }>(
      `select scope from tenant.record_counter_scopes
        where tenant_id = $1::uuid and field_id = $2::uuid and scope = any($3::text[])`,
      [tx.tenantId, fieldId, scopes],
    ),
  );
  return rows.map((r) => r.scope);
}

/** The stored next value of each of these fields without a pattern; absent before the first. */
async function plainValues(db: TenantDb, fields: NumberedField[]): Promise<Map<string, number>> {
  const ids = fields.filter((f) => f.pattern === null).map((f) => f.field.id);
  if (ids.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query<{ field_id: string; next_value: string }>(
      `select field_id::text as field_id, next_value::text as next_value
         from tenant.record_counters where tenant_id = $1::uuid and field_id = any($2::uuid[])`,
      [tx.tenantId, ids],
    ),
  );
  return new Map(rows.map((r) => [r.field_id, Number(r.next_value)]));
}

/**
 * `money.numbering.list`: the counters of every numbered field the caller may see (of `typeId`, or
 * of every type), field by field in the order of the schema, each field's newest period first. Rows
 * the present pattern cannot produce and rows of a record the caller may not read are dropped
 * before any bound, so neither they nor their number show; `more` speaks of visible counters only.
 */
export async function listCounters(
  ctx: NumberingContext,
  input: { typeId?: string | undefined } = {},
  deps: { now?: () => Date } = {},
): Promise<CounterList> {
  const typeId = input.typeId?.toLowerCase();
  const fields = visibleFields(ctx).filter((f) => typeId === undefined || f.type.id === typeId);
  const byEntity = fields.some((f) => f.pattern !== null && f.per?.type === 'legalEntity');
  const [plain, entities] = await Promise.all([
    plainValues(ctx.db, fields),
    byEntity ? listEntities(ctx.db) : [],
  ]);
  const known = {
    entities: new Map(entities.map((e) => [e.id, e])),
    records: new ReadableRecords(ctx),
    now: deps.now?.() ?? new Date(),
  };
  const counters: Counter[] = [];
  let more = false;
  for (const target of fields) {
    if (more && counters.length >= COUNTERS_MAX) break;
    const limit = Math.min(COUNTERS_PER_FIELD_MAX, COUNTERS_MAX - counters.length);
    // One more than fits, to know whether the bound leaves one out.
    const found =
      target.pattern === null
        ? [plainCounter(target, plain.get(target.field.id) ?? 1)]
        : await patternCounters(ctx, target, limit + 1, known);
    if (found.length > limit) more = true;
    counters.push(...found.slice(0, limit));
  }
  return { counters, more };
}

const plainCounter = ({ type, field }: NumberedField, nextValue: number): Counter => ({
  typeId: type.id,
  fieldId: field.id,
  scope: '',
  nextValue,
  sample: formatNumber(field, nextValue),
});

// ---------- the audit log ----------

/** The object kind of the audit row of a raise; its id is `<field id>|<scope>`. */
export const COUNTER_AUDIT_KIND = 'number_counter';

/**
 * Of the objects of audit rows of `COUNTER_AUDIT_KIND`, those whose counter the caller may see, by the
 * rule of `listCounters`: of a field they see, with a scope its present pattern can produce, and one
 * kept for a record only when their store returns that record. A scope of an earlier pattern is left
 * out: nobody can tell any more which field, perhaps a hidden one, it was dated by or counted per.
 */
export async function visibleCounterObjects(
  ctx: Pick<NumberingContext, 'db' | 'schema' | 'policy' | 'store'>,
  objectIds: readonly string[],
): Promise<Set<string>> {
  const seen = new Set<string>();
  if (objectIds.length === 0) return seen;
  const fields = new Map(visibleFields(ctx).map((f) => [f.field.id, f]));
  const ofEntity: { id: string; period: string; per: string; fiscal: boolean }[] = [];
  const ofRecord = new Map<string, { id: string; per: string }[]>();
  for (const id of new Set(objectIds)) {
    const { period: fieldId, per: scope } = partsOf(id);
    const target = fields.get(fieldId);
    const named = target ? namedBy(target, scope) : null;
    if (!target || !named) continue;
    if (named.kind === 'nothing') seen.add(id);
    else if (named.kind === 'entity') {
      const fiscal = target.pattern?.period === 'fiscal';
      ofEntity.push({ id, ...partsOf(scope), fiscal });
    } else {
      const rows = ofRecord.get(named.typeId) ?? [];
      rows.push({ id, per: named.id });
      ofRecord.set(named.typeId, rows);
    }
  }
  if (ofEntity.length > 0) {
    const entities = new Map((await listEntities(ctx.db)).map((e) => [e.id, e]));
    for (const { id, period, per, fiscal } of ofEntity) {
      const entity = entities.get(per);
      if (entity && (!fiscal || fiscalPeriodOf(entity, period))) seen.add(id);
    }
  }
  const records = new ReadableRecords(ctx);
  for (const [typeId, rows] of ofRecord) {
    const readable = await records.among(
      typeId,
      rows.map((r) => r.per),
    );
    for (const { id, per } of rows) if (readable.has(per)) seen.add(id);
  }
  return seen;
}

// ---------- the change ----------

const refuse = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};
/** Every cause of a refused scope is this one answer: it never tells which ids exist. */
const invalidScope = (): never => refuse('scope', 'invalid_scope');

/**
 * Checks what of `scope` needs no transaction: its form, and an option or record it names. The
 * answer is the entity id that is left to look up, inside the change.
 */
async function checkedScope(
  ctx: NumberingContext,
  target: NumberedField,
  scope: string,
): Promise<{ entityId: string | null }> {
  const named = namedBy(target, scope);
  if (!named) return invalidScope();
  if (named.kind === 'entity') return { entityId: named.id };
  if (named.kind === 'record') {
    const readable = await new ReadableRecords(ctx).among(named.typeId, [named.id]);
    if (!readable.has(named.id)) return invalidScope();
  }
  return { entityId: null };
}

/**
 * The entity of a scope, read in the change. A fiscal scope locks it as a create does
 * (`lockEntitiesIn`), so its fiscal year start does not change before this row is committed.
 */
async function checkEntity(
  tx: TenantWriteTx,
  target: PatternField,
  scope: string,
  id: string,
): Promise<LegalEntity> {
  const fiscal = target.pattern.period === 'fiscal';
  const entity = (await (fiscal ? lockEntitiesIn : entitiesIn)(tx, [id])).get(id);
  if (!entity || (fiscal && !fiscalPeriodOf(entity, partsOf(scope).period))) return invalidScope();
  return entity;
}

/**
 * Sets the counter to `next` and answers the value it had, null when it had no row. PostgreSQL 16
 * gives no old row from an upsert, so the row is inserted first; when another change holds the
 * same new row this waits for it, and then locks and reads what that change committed.
 */
async function writeCounter(
  tx: TenantWriteTx,
  target: NumberedField,
  scope: string,
  next: number,
): Promise<number | null> {
  const plain = target.pattern === null;
  const table = plain ? 'tenant.record_counters' : 'tenant.record_counter_scopes';
  const key = [tx.tenantId, target.field.id, ...(plain ? [] : [scope])];
  const where = `tenant_id = $1::uuid and field_id = $2::uuid${plain ? '' : ' and scope = $3::text'}`;
  const n = key.length;
  const added = await tx.query(
    `insert into ${table} (tenant_id, field_id, ${plain ? '' : 'scope, '}type_id, next_value)
     values ($1::uuid, $2::uuid, ${plain ? '' : '$3::text, '}$${n + 1}::uuid, $${n + 2}::bigint)
     on conflict do nothing
     returning 1 as added`,
    [...key, target.type.id, String(next)],
  );
  if (added.length > 0) return null;
  const [row] = await tx.query<{ next_value: string }>(
    `select next_value::text as next_value from ${table} where ${where} for update`,
    key,
  );
  if (!row) throw new Error(`the counter of field ${target.field.key} has no row`);
  const old = Number(row.next_value);
  if (next <= old) refuse('next', 'not_higher');
  await tx.query(`update ${table} set next_value = $${n + 1}::bigint where ${where}`, [
    ...key,
    String(next),
  ]);
  return old;
}

/**
 * Refuses a raise from `from` to `next` that would leave a gap in a series of numbers taken at the
 * posting (docs/design/part-15.md D8). It is free while no document stands in the scope: the series
 * of an older system is continued. Later it may only skip numbers that are printed on a document
 * already, which a changed pattern can lead to; else no posting would pass (`number_taken`) and no
 * raise would help. A document is one that is posted or reversed, whatever pattern numbered it.
 *
 * Asked after `writeCounter`, in statements of their own: a posting holds the counter row until it
 * commits, so its document is seen here. A refusal takes the raise back with the change.
 */
async function refuseGap(
  tx: TenantWriteTx,
  target: NumberedField,
  scope: string,
  entity: LegalEntity | undefined,
  { from, next }: { from: number; next: number },
): Promise<void> {
  const { type, field, pattern } = target;
  if (!numberedAtPosting(field) || next <= from) return;
  const entityId = entity?.id ?? null;
  const days = pattern && periodDays(pattern, partsOf(scope).period, entity?.fiscalYearStartMonth);
  if (!(await hasPostedDocument(tx, type, { entityId, days }))) return;
  const range = { from, to: next, textOf: printerOf(target, scope, entity) };
  if (!(await allNumbersPrinted(tx, type, field, entityId, range))) refuse('next', 'gap_free');
}

/**
 * `money.numbering.setNext`: the next number of the counter `scope` of a field becomes `next`,
 * which must be above the stored value; a counter without a row takes any `next`. The scope must
 * be one the field's pattern can produce for something the caller may read. A number taken at the
 * posting is never skipped once its series has begun (`gap_free`).
 */
export async function raiseCounter(
  ctx: NumberingContext,
  input: { fieldId: string; scope: string; next: number },
): Promise<{ fieldId: string; scope: string; nextValue: number }> {
  // The stored form: the audit row, the command log and the event name the field as it is kept.
  const fieldId = input.fieldId.toLowerCase();
  const target = visibleFields(ctx).find((f) => f.field.id === fieldId);
  if (!target) throw new MoneyNumberFieldNotFound();
  const { scope, next } = input;
  if (!Number.isInteger(next) || next < 1 || next > COUNTER_NEXT_MAX) {
    refuse('next', 'out_of_range');
  }
  const { entityId } = await checkedScope(ctx, target, scope);
  let entity: LegalEntity | undefined;
  await commitChange<{ old: number | null }>(ctx.db, {
    actor: ctx.actor,
    action: 'money.counter.raise',
    object: { kind: COUNTER_AUDIT_KIND, id: `${fieldId}|${scope}` },
    authorize: async () => {},
    validate: async (tx) => {
      if (entityId !== null && target.pattern !== null)
        entity = await checkEntity(tx, target, scope, entityId);
    },
    apply: async (tx) => {
      const old = await writeCounter(tx, target, scope, next);
      await refuseGap(tx, target, scope, entity, { from: old ?? 1, next });
      return { old };
    },
    audit: ({ old }) => ({ changes: { nextValue: [old, next] } }),
    events: () => [{ topic: 'money.counter.raised', payload: { fieldId, scope } }],
  });
  return { fieldId, scope, nextValue: next };
}
