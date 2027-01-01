// The data of one printed template, read as one person (design part 10, 2.13, 2.15, 2.16 and 4.2
// "Server"). `loadPrintCtx` turns the needs of the print walk into the `PrintCtx` the blocks print
// from. Every read goes through the person's own record store: records by `get`, lists by `list`
// in pages of 200, totals by `totals`, reference labels by `labels`, formulas by `planFormula`
// with the person's hidden fields and `evalOnRecords` over the same store; people by `listPeople`
// (the member list every member may read), company names by `entityNames` (only of ids the store
// returned: values of rows, report keys and formula values) and images by `loadImage` (the checks
// of a download).
// A field the person may not see is absent from the rows the store returns and prints empty; a
// formula that names one does not plan and prints empty.
//
// `usedFieldIds` are the fields the template reads, worked out from the needs and the schema
// before anything is loaded, so `strict` (2.15) refuses with `PrintStrictError` before a byte of
// record data or an image is read. Nothing here reads as the system.
//
// Report blocks (design 2.22, 2.25, section 5 T10B) read through the same loader. A totals need
// with `report: true` asks for the exact count, gives a measure over a field the person may not
// see as `null` in each group (that measure never reaches the store; with every measure hidden a
// grouped need still gets its groups, by a count it never shows), is `null` when its
// `groupBy` or `thenBy` is hidden or unknown, and gets labels and names for the ids of its keys.
// That is the second lock: a report file is built from the page the person sees (`reportPageOf`,
// ./template.ts), which holds no such need.
// Print templates never set the flag and load as before. `deadline` stops a load before the next
// store call (`PrintDeadlineError`), and `empty` says why lists and totals came back empty. The
// people named by a report's person variables (`personVars`) are named as the others are.
//
// A read can also fail with neither a limit nor a refusal: the database is busy, a connection
// broke. A list, record, label or formula then prints empty, unless `failOnReadError` is set: then
// the load fails with that error, so that a document nobody can call back is not made without it.
import type { ResolvedRecordType } from '@erp/config';
import type { TenantDb } from '@erp/db';
import { type ImageData, textDir } from '@erp/print';
import { type FormatField, formatValue } from '@erp/print/format';
import type {
  PrintCtx,
  PrintImageRef,
  PrintListNeed,
  PrintNeed,
  PrintTotalsNeed,
  PrintTotalsResult,
  Scope,
} from '@erp/print/walk';
import {
  type AccessPolicy,
  type FieldDef,
  ForbiddenError,
  NotFoundError,
  type Operand,
  QueryLimitError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
  SYSTEM_FIELDS,
  type TotalsResult,
  ValidationError,
} from '@erp/records';
import type { Expr, ExprNode } from '@erp/records/expr';
import {
  currencyDigits,
  evalOnRecords,
  type FormulaBase,
  fromFValue,
  type PlanFormulaResult,
  planFormula,
  type RecordResult,
} from '@erp/records/formula/server';
import { waitsForDatabase } from '../hosting/waits.ts';
import { entityNames } from '../money/entity-names.ts';
import { listPeople, PEOPLE_IDS_MAX } from '../notifications/people.ts';
import { hiddenFor } from '../workflows/publish-check.ts';
import { imageBudget, loadImage } from './images.ts';
import { printText } from './text.ts';

// ---------- errors ----------

export type PrintRenderCode =
  | 'print_template_missing'
  | 'print_record_missing'
  | 'print_member_missing';

/** A document that cannot be built: no template, no record the person may read, no member. */
export class PrintRenderError extends Error {
  constructor(
    readonly code: PrintRenderCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'PrintRenderError';
  }
}

export type PrintStrictCode = 'print_hidden_field' | 'print_image_missing' | 'print_record_missing';

/**
 * A strict render refused (design 2.15, 10.1): the template reads fields the person may not see
 * (`print_hidden_field`), or an image of a field they see could not be inlined
 * (`print_image_missing`). `fieldIds` are those fields, ascending.
 */
export class PrintStrictError extends Error {
  readonly fieldIds: string[];
  constructor(
    readonly code: PrintStrictCode,
    fieldIds: readonly string[],
  ) {
    super(`${code}: ${fieldIds.join(', ')}`);
    this.name = 'PrintStrictError';
    this.fieldIds = [...fieldIds];
  }
}

/**
 * A load that passed its `deadline` (design 2.25): thrown before the next store call, so a report
 * export stops within its run and answers `report_too_large`.
 */
export class PrintDeadlineError extends Error {
  constructor(message = 'print_deadline') {
    super(message);
    this.name = 'PrintDeadlineError';
  }
}

// ---------- input and result ----------

/** Rows of a list read per call of `store.list`. */
export const PRINT_LIST_PAGE = 200;

export interface LoadPrintInput {
  /** The person's record store: every record read of the document goes through it. */
  store: RecordStore;
  /** The schema and policy of that store. */
  schema: SchemaView;
  policy: AccessPolicy;
  needs: readonly PrintNeed[];
  /** The template's scope (`page.$typeId` included); `$typeId` never reaches the store. */
  scope: Scope;
  lang: string;
  timeZone: string;
  tenantId: string;
  /** The tenant's database, for images. */
  db: TenantDb;
  /** The record types of the person's resolved configuration. */
  recordTypes: readonly ResolvedRecordType[];
  /** The tenant's logo, as the caller resolved it. */
  logoFileId?: string | null | undefined;
  /** Refuse with `PrintStrictError` instead of printing a hidden field or a missing image. */
  strict?: boolean | undefined;
  /**
   * An epoch time in ms: checked before every store call; past it the load throws
   * `PrintDeadlineError`. Absent: no deadline.
   */
  deadline?: number | undefined;
  /**
   * Names of page variables (`scope.vars`) that hold a person's id (a `report.params` item of
   * kind `user`): those people are named with the others, so a parameter prints a name.
   */
  personVars?: readonly string[] | undefined;
  /**
   * Throw the error of a list, record, label or formula that could not be read, unchanged, instead
   * of printing it empty. A limit or a refusal of the store is no such error. Off by default.
   */
  failOnReadError?: boolean | undefined;
}

/** Why lists and totals came back empty (`null`), and totals that were cut. */
export interface PrintEmpty {
  /** Needs the guard of the store stopped or refused (`QueryLimitError`, records.md §6.13). */
  tooSlow: number;
  /**
   * Needs the store refused (`ValidationError`, `ForbiddenError`, `NotFoundError`), and report
   * totals whose `groupBy` or `thenBy` the person may not see or that does not exist.
   */
  refused: number;
  /** Totals results with `truncated: true` (more than 1,000 groups or pairs). */
  groupsTruncated: number;
}

export interface LoadedPrint {
  ctx: PrintCtx;
  /** Those of `usedFieldIds` the person may not see, ascending. */
  hiddenFieldIds: string[];
  /** Every field the template reads, ascending. */
  usedFieldIds: string[];
  /** How many lists had more rows than their `max`. */
  truncated: number;
  /** Why needs came back empty. */
  empty: PrintEmpty;
}

type Plan = Extract<PlanFormulaResult, { ok: true }>['plan'];
type FType = Plan['type'];
type FValue = NonNullable<RecordResult['value']>;
type QueryScope = Pick<Scope, 'today' | 'page' | 'vars'>;

const SEP = '\u0000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const recordKey = (typeId: string, id: string) => `${typeId}${SEP}${id}`;
const formulaKey = (typeId: string, id: string, formula: string) =>
  `${typeId}${SEP}${id}${SEP}${formula}`;
const imageKey = (ref: PrintImageRef): string =>
  ref.kind === 'logo' ? 'logo' : ['field', ref.typeId, ref.id, ref.fieldId, ref.index].join(SEP);
const needKey = (need: PrintNeed): string => JSON.stringify(need);

// ---------- used fields ----------

/** The schema's field `fieldId` of `typeId`, if any. */
function fieldOf(schema: SchemaView, typeId: string | undefined, fieldId: string) {
  if (typeId === undefined) return undefined;
  return schema.types.find((t) => t.id === typeId)?.fields.find((f) => f.id === fieldId);
}

/** The target type of a reference field; undefined when the field is no reference. */
function targetOf(schema: SchemaView, typeId: string | undefined, fieldId: string) {
  const field = fieldOf(schema, typeId, fieldId);
  return field && (field.type === 'reference' || field.type === 'multiReference')
    ? field.targetTypeId
    : undefined;
}

/** Every `{ field }` operand of an expression, at any depth. */
function exprFields(expr: Expr | undefined): string[] {
  const out: string[] = [];
  const operand = (o: Operand | undefined) => {
    if (o && typeof o === 'object' && 'field' in o && typeof o.field === 'string') {
      out.push(o.field);
    }
  };
  const visit = (node: ExprNode | undefined): void => {
    if (!node || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (Array.isArray(n.args)) for (const a of n.args) visit(a as ExprNode);
    if (n.arg !== undefined) {
      if (n.op === 'not') visit(n.arg as ExprNode);
      else operand(n.arg as Operand);
    }
    // The two sides of a comparison, read by name so no physical side is spelled out.
    for (const [name, side] of Object.entries(n)) {
      if (name === 'args' || name === 'arg' || name === 'op') continue;
      if (Array.isArray(side)) for (const o of side) operand(o as Operand);
      else operand(side as Operand);
    }
  };
  visit(expr?.root);
  return out;
}

/** The fields one template reads, as (type, field) pairs, each once. */
class UsedFields {
  private readonly pairs = new Map<string, { typeId: string; fieldId: string }>();

  add(typeId: string | undefined, fieldId: string): void {
    // A field reached through something that is no reference has no type: it counts as hidden.
    const t = typeId ?? '';
    this.pairs.set(`${t}${SEP}${fieldId}`, { typeId: t, fieldId });
  }

  /** The reference path `via` from `typeId`, each member used; the type at its end. */
  path(schema: SchemaView, typeId: string | undefined, via: readonly string[]): string | undefined {
    let type = typeId;
    for (const ref of via) {
      this.add(type, ref);
      type = targetOf(schema, type, ref);
    }
    return type;
  }

  /** What a formula's plan reads, planned without `hidden`. */
  formula(schema: SchemaView, typeId: string, src: string): void {
    let planned: PlanFormulaResult;
    try {
      planned = planFormula(schema, typeId, src, 'value');
    } catch {
      return;
    }
    if (!planned.ok) return;
    for (const id of planned.plan.deps) this.add(typeId, id);
    for (const need of planned.plan.needs) {
      if (need.k === 'via') {
        const end = this.path(schema, typeId, need.path);
        for (const id of need.fields) this.add(end, id);
      } else {
        this.add(need.typeId, need.fieldId);
      }
    }
  }

  ids(): string[] {
    return [...new Set([...this.pairs.values()].map((p) => p.fieldId))].sort();
  }

  hidden(isHidden: (typeId: string, fieldId: string) => boolean): string[] {
    const out = new Set<string>();
    for (const p of this.pairs.values()) if (isHidden(p.typeId, p.fieldId)) out.add(p.fieldId);
    return [...out].sort();
  }
}

function usedFieldsOf(schema: SchemaView, needs: readonly PrintNeed[]): UsedFields {
  const used = new UsedFields();
  for (const need of needs) {
    if (need.source === 'records' && need.kind === 'record') {
      const end = used.path(schema, need.typeId, need.via ?? []);
      for (const id of need.fields ?? []) used.add(end, id);
    } else if (need.source === 'records' && need.kind === 'list') {
      for (const id of need.fields ?? []) used.add(need.typeId, id);
      for (const id of exprFields(need.filter)) used.add(need.typeId, id);
      for (const s of need.sort ?? []) used.add(need.typeId, s.field);
      for (const f of need.formulas ?? []) used.formula(schema, need.typeId, f);
    } else if (need.source === 'records' && need.kind === 'totals') {
      for (const id of exprFields(need.filter)) used.add(need.typeId, id);
      if (need.groupBy) used.add(need.typeId, need.groupBy.field);
      if (need.thenBy) used.add(need.typeId, need.thenBy.field);
      for (const m of need.measures) if (m.fn !== 'count') used.add(need.typeId, m.field);
    } else if (need.source === 'formula') {
      used.formula(schema, need.typeId, need.formula);
    } else if (need.source === 'image' && need.ref.kind === 'field') {
      used.add(need.ref.typeId, need.ref.fieldId);
    }
  }
  return used;
}

// ---------- formula values ----------

const defOf = (type: string, targetTypeId?: string): FieldDef =>
  ({ id: '', key: '', type, ...(targetTypeId ? { targetTypeId } : {}) }) as FieldDef;

interface Rounding {
  round(dp: number, rm?: number): FValue;
}

/** A formula value in the record store's value shape (2.16, decision T10AS03); null for none. */
function storedOf(type: FType, value: FValue | null): unknown {
  if (value === null || value === undefined) return null;
  if (typeof type === 'object') {
    if ('list' in type) {
      if (!Array.isArray(value)) return null;
      const items = value.map((v) => storedOf(type.list, v)).filter((v) => v !== null);
      return items.length > 0 ? items : null;
    }
    return typeof value === 'string' && value !== '' ? value : null;
  }
  if (type === 'duration') {
    const ms = Number(String((value as { ms: unknown }).ms));
    return Number.isFinite(ms) ? { ms } : null;
  }
  if (type === 'money') {
    const exact = fromFValue(defOf('money'), value);
    if (exact !== undefined) return exact;
    // More digits than the currency has: rounded half up to its minor unit for paper.
    const m = value as { amount: Rounding; currency: string };
    try {
      const amount = m.amount.round(currencyDigits(m.currency), 1);
      return fromFValue(defOf('money'), { amount, currency: m.currency } as FValue) ?? null;
    } catch {
      return null;
    }
  }
  return fromFValue(defOf(type), value) ?? null;
}

/** `h:mm:ss` of a number of milliseconds, as the formula language writes a duration. */
function durationText(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  let rest = Math.round(Math.abs(ms) / 1000);
  const hours = Math.floor(rest / 3600);
  rest -= hours * 3600;
  const minutes = Math.floor(rest / 60);
  const seconds = rest - minutes * 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${sign}${hours}:${two(minutes)}:${two(seconds)}`;
}

/** Collects the ids a value of `type` holds that need a label or a person's name. */
function idsOfValue(
  type: FType,
  stored: unknown,
  labels: Map<string, Set<string>>,
  people: Set<string>,
): void {
  if (stored === null || stored === undefined) return;
  if (typeof type === 'object' && 'list' in type) {
    if (Array.isArray(stored)) for (const v of stored) idsOfValue(type.list, v, labels, people);
    return;
  }
  if (typeof stored !== 'string') return;
  if (typeof type === 'object' && 'record' in type) addTo(labels, type.record, stored);
  else if (type === 'user') people.add(stored);
}

function addTo(map: Map<string, Set<string>>, key: string, id: string): void {
  const set = map.get(key) ?? new Set<string>();
  set.add(id);
  map.set(key, set);
}

/** A choice field of the person's record types by id (its options), else a bare choice. */
function choiceField(recordTypes: readonly ResolvedRecordType[], fieldId: string, list: boolean) {
  for (const t of recordTypes) {
    const f = t.fields.find((x) => x.id === fieldId);
    if (f) return { ...(f as FormatField), type: list ? 'multiChoice' : 'choice' };
  }
  return { type: list ? 'multiChoice' : 'choice' };
}

/** The text of a formula value as the field of its type prints. */
function formulaText(
  type: FType,
  stored: unknown,
  format: (field: FormatField, value: unknown) => string,
  recordTypes: readonly ResolvedRecordType[],
): string {
  if (typeof type === 'object') {
    if ('record' in type) return format({ type: 'reference', targetTypeId: type.record }, stored);
    if ('choice' in type) return format(choiceField(recordTypes, type.choice, false), stored);
    const el = type.list;
    if (typeof el === 'object' && 'record' in el) {
      return format({ type: 'multiReference', targetTypeId: el.record }, stored);
    }
    if (typeof el === 'object' && 'choice' in el) {
      return format(choiceField(recordTypes, el.choice, true), stored);
    }
    return (Array.isArray(stored) ? stored : [])
      .map((v) => formulaText(el, v, format, recordTypes))
      .join(', ');
  }
  if (type === 'duration') return durationText((stored as { ms: number }).ms);
  return format({ type }, stored);
}

// ---------- the loader ----------

/** The scope given to the store: today, the variables and the page without `$typeId`. */
function queryScope(scope: Scope): QueryScope {
  const out: QueryScope = {};
  if (scope.today !== undefined) out.today = scope.today;
  if (scope.vars !== undefined) out.vars = scope.vars;
  if (scope.page !== undefined) {
    const { $typeId: _dropped, ...page } = scope.page;
    out.page = page;
  }
  return out;
}

/**
 * Reads a list in pages of `PRINT_LIST_PAGE` until `max`; `cut` when more rows exist. Each page is
 * a transaction of its own, so a record written meanwhile can come up on two: the first one stays.
 */
async function readList(
  store: RecordStore,
  need: PrintListNeed,
  scope: QueryScope,
  inTime: () => void,
): Promise<{ rows: RecordRow[]; cut: boolean }> {
  const rows: RecordRow[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  const max = Math.max(0, Math.floor(need.max));
  while (rows.length < max) {
    inTime();
    const page = await store.list({
      typeId: need.typeId,
      ...(need.filter ? { filter: need.filter } : {}),
      ...(need.sort ? { sort: need.sort.map((s) => ({ field: s.field, dir: s.dir })) } : {}),
      limit: Math.min(PRINT_LIST_PAGE, max - rows.length),
      ...(cursor ? { cursor } : {}),
      scope,
    });
    for (const row of page.rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
    cursor = page.nextCursor;
    if (cursor === null) return { rows: rows.slice(0, max), cut: rows.length > max };
  }
  return { rows: rows.slice(0, max), cut: true };
}

/**
 * Why a store call failed, for `empty`: the guard (`tooSlow`), a refusal (`refused`), or `null`
 * for any other error. Never a reason, and thrown again: a passed deadline, and that the database lets
 * the tenant in later (its record would look as if it were gone, and a list as if it were empty).
 */
export function whyEmpty(error: unknown): 'tooSlow' | 'refused' | null {
  if (error instanceof PrintDeadlineError || waitsForDatabase(error)) throw error;
  if (error instanceof QueryLimitError) return 'tooSlow';
  if (
    error instanceof ValidationError ||
    error instanceof ForbiddenError ||
    error instanceof NotFoundError
  ) {
    return 'refused';
  }
  return null;
}

/** `store` for `evalOnRecords`, and the errors its reads threw: any other error is a formula's own. */
function watchReads(store: RecordStore): { store: RecordStore; failed: ReadonlySet<unknown> } {
  const failed = new Set<unknown>();
  const watch =
    <A extends unknown[], R>(read: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await read(...args);
      } catch (error) {
        failed.add(error);
        throw error;
      }
    };
  const watched: RecordStore = {
    ...store,
    get: watch((typeId, id) => store.get(typeId, id)),
    getMany: watch((typeId, ids) => store.getMany(typeId, ids)),
    list: watch((q) => store.list(q)),
    totals: watch((q, options) => store.totals(q, options)),
  };
  return { store: watched, failed };
}

/** The type a field of `typeId` behaves as: a system field's (§2.5) or the schema field's. */
function fieldTypeOf(
  schema: SchemaView,
  typeId: string,
  ref: string,
): { type: string; targetTypeId?: string | undefined } | undefined {
  if (Object.hasOwn(SYSTEM_FIELDS, ref)) {
    return { type: SYSTEM_FIELDS[ref as keyof typeof SYSTEM_FIELDS].type };
  }
  const field = fieldOf(schema, typeId, ref);
  return field ? { type: field.type, targetTypeId: field.targetTypeId } : undefined;
}

/** Whether the person's policy lets them read `typeId` at all (as `hiddenFor` reads it). */
function canRead(policy: AccessPolicy, typeId: string): boolean {
  const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  return entry?.read?.allow === true;
}

/**
 * The store query of a report totals need (`report: true`): `null` when the person may not read
 * its type, or its `groupBy` or `thenBy` is hidden from the person or unknown; else the measures
 * the person may see, and for each measure of the need its position among them (`-1`: hidden,
 * printed as `null`).
 */
function reportMeasures(
  schema: SchemaView,
  policy: AccessPolicy,
  isHidden: (typeId: string, fieldId: string) => boolean,
  need: PrintTotalsNeed,
): { measures: PrintTotalsNeed['measures']; at: number[] } | null {
  // A type the person may not read hides every field: without this, a need whose measures all
  // name fields would run no query and give nulls instead of being refused, as the store does.
  if (!canRead(policy, need.typeId)) return null;
  for (const g of [need.groupBy, need.thenBy]) {
    if (g === undefined) continue;
    if (isHidden(need.typeId, g.field) || !fieldTypeOf(schema, need.typeId, g.field)) return null;
  }
  const measures: PrintTotalsNeed['measures'] = [];
  const at = need.measures.map((m) => {
    if (m.fn !== 'count' && isHidden(need.typeId, m.field)) return -1;
    measures.push(m);
    return measures.length - 1;
  });
  return { measures, at };
}

/** A store result put back in the order of the need's measures, `null` where `at` is `-1`. */
function withHidden(result: TotalsResult, at: readonly number[]): PrintTotalsResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      values: at.map((i) => (i < 0 ? null : (g.values[i] ?? null))),
    })),
  };
}

/** `ids` in pieces of `size`. */
function chunks<T>(ids: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/**
 * The print context of `needs` as the person of `store` and `policy` may see it. With `strict`, a
 * used field they may not see throws `PrintStrictError` `print_hidden_field` before anything is
 * read, and an image of a visible field that holds a file which cannot be inlined throws
 * `print_image_missing`.
 */
export async function loadPrintCtx(input: LoadPrintInput): Promise<LoadedPrint> {
  const { store, schema, policy, needs, scope, lang, timeZone, recordTypes } = input;
  const isHidden = hiddenFor({ policy });
  const used = usedFieldsOf(schema, needs);
  const usedFieldIds = used.ids();
  const hiddenFieldIds = used.hidden(isHidden);
  if (input.strict && hiddenFieldIds.length > 0) {
    throw new PrintStrictError('print_hidden_field', hiddenFieldIds);
  }

  const deadline = input.deadline;
  const inTime = () => {
    if (deadline !== undefined && Date.now() > deadline) throw new PrintDeadlineError();
  };
  /**
   * Throws what `whyEmpty` throws, and with `failOnReadError` every error of a read that is no limit
   * and no refusal.
   */
  const failOn = (error: unknown) => {
    const why = whyEmpty(error);
    if (input.failOnReadError && why === null) throw error;
  };
  const empty: PrintEmpty = { tooSlow: 0, refused: 0, groupsTruncated: 0 };
  const storeScope = queryScope(scope);
  const records = new Map<string, RecordRow | null>();
  const read = async (typeId: string, id: string): Promise<RecordRow | null> => {
    const key = recordKey(typeId, id);
    if (records.has(key)) return records.get(key) ?? null;
    inTime();
    let row: RecordRow | null = null;
    try {
      row = await store.get(typeId, id);
    } catch (error) {
      failOn(error);
      row = null;
    }
    records.set(key, row);
    return row;
  };

  // Records: the printed record, then each reference of `via` by `get` of its target type. A
  // hidden or empty reference (absent from the row the person sees) ends the path.
  for (const need of needs) {
    if (need.source !== 'records' || need.kind !== 'record') continue;
    let row = await read(need.typeId, need.id);
    let typeId: string | undefined = need.typeId;
    for (const ref of need.via ?? []) {
      if (!row || typeId === undefined) break;
      const next = Object.hasOwn(row.values, ref) ? row.values[ref] : undefined;
      typeId = targetOf(schema, typeId, ref);
      if (typeId === undefined || typeof next !== 'string' || next === '') break;
      row = await read(typeId, next);
    }
  }

  // Lists and totals.
  const lists = new Map<string, RecordRow[] | null>();
  const totals = new Map<string, PrintTotalsResult | null>();
  let truncated = 0;
  for (const need of needs) {
    if (need.source !== 'records') continue;
    if (need.kind === 'list') {
      try {
        const { rows, cut } = await readList(store, need, storeScope, inTime);
        lists.set(needKey(need), rows);
        if (cut) truncated += 1;
      } catch (error) {
        failOn(error);
        const why = whyEmpty(error);
        if (why) empty[why] += 1;
        lists.set(needKey(need), null);
      }
    } else if (need.kind === 'totals') {
      const key = needKey(need);
      if (totals.has(key)) continue;
      // A report need sends only the measures the person may see; a template sends them all
      // and is refused by the store when one is hidden.
      const plan = need.report
        ? reportMeasures(schema, policy, isHidden, need)
        : { measures: need.measures, at: null };
      if (plan === null) {
        empty.refused += 1;
        totals.set(key, null);
        continue;
      }
      // Every measure hidden but grouped, in a report: the groups are keys of fields the person
      // sees, so they come from the store by a count that `plan.at` (all -1) never shows (design
      // section 5, T10B: a hidden measure is an empty column, not an empty block).
      const keysOnly = plan.measures.length === 0 && need.groupBy !== undefined && plan.at !== null;
      if (plan.measures.length === 0 && !keysOnly) {
        // Every measure is hidden: nothing to ask the store.
        const nulls = need.measures.map(() => null);
        totals.set(key, {
          groups: need.groupBy ? [] : [{ key: null, values: nulls }],
          truncated: false,
        });
        continue;
      }
      inTime();
      try {
        const result = await store.totals({
          typeId: need.typeId,
          ...(need.filter ? { filter: need.filter } : {}),
          ...(need.groupBy ? { groupBy: need.groupBy } : {}),
          ...(need.thenBy ? { thenBy: need.thenBy } : {}),
          measures: keysOnly ? [{ fn: 'count' }] : plan.measures,
          scope: storeScope,
          ...(need.report ? { exactCount: true } : {}),
        });
        if (result.truncated) empty.groupsTruncated += 1;
        totals.set(key, plan.at ? withHidden(result, plan.at) : result);
      } catch (error) {
        const why = whyEmpty(error);
        // A report need fails on anything but the guard or a refusal; a template prints empty.
        if (why === null && need.report) throw error;
        if (why) empty[why] += 1;
        totals.set(key, null);
      }
    }
  }

  // Formulas: planned once per type and text with the person's hidden fields, evaluated on the
  // rows that need them through the person's store.
  const wanted = new Map<
    string,
    { typeId: string; formula: string; rows: Map<string, RecordRow> }
  >();
  const want = (typeId: string, formula: string, row: RecordRow) => {
    const key = `${typeId}${SEP}${formula}`;
    const entry = wanted.get(key) ?? { typeId, formula, rows: new Map<string, RecordRow>() };
    entry.rows.set(row.id, row);
    wanted.set(key, entry);
  };
  for (const need of needs) {
    if (need.source === 'formula') {
      const row = await read(need.typeId, need.id);
      if (row) want(need.typeId, need.formula, row);
    } else if (need.source === 'records' && need.kind === 'list') {
      const rows = lists.get(needKey(need)) ?? [];
      for (const f of need.formulas ?? []) for (const row of rows) want(need.typeId, f, row);
    }
  }
  const base: FormulaBase = {
    now: new Date(scope.now),
    today: scope.today ?? scope.now.slice(0, 10),
    timeZone,
    userId: scope.user.id,
    currencyDigits,
  };
  const formulas = new Map<string, { type: FType; stored: unknown }>();
  const reads = watchReads(store);
  for (const entry of wanted.values()) {
    let planned: PlanFormulaResult;
    try {
      planned = planFormula(schema, entry.typeId, entry.formula, 'value', { hidden: isHidden });
    } catch {
      continue;
    }
    if (!planned.ok) continue;
    const rows = [...entry.rows.values()];
    let results: RecordResult[];
    inTime();
    try {
      results = await evalOnRecords(reads.store, entry.typeId, rows, planned.plan, base, {
        schema,
        policy,
      });
    } catch (error) {
      if (reads.failed.has(error)) failOn(error);
      continue;
    }
    rows.forEach((row, i) => {
      const r = results[i];
      if (!r || r.error !== undefined) return;
      const stored = storedOf(planned.plan.type, r.value);
      if (stored === null) return;
      formulas.set(formulaKey(entry.typeId, row.id, entry.formula), {
        type: planned.plan.type,
        stored,
      });
    });
  }

  // Labels of every reference value loaded, names of every person and company.
  const labelIds = new Map<string, Set<string>>();
  const peopleIds = new Set<string>();
  const entityIds = new Set<string>();
  // The system fields a list prints (`ownerId`, `id`): members of the row, not of its values.
  for (const need of needs) {
    if (need.source !== 'records' || need.kind !== 'list') continue;
    const system = (need.fields ?? []).filter((f) => Object.hasOwn(SYSTEM_FIELDS, f));
    if (system.length === 0) continue;
    for (const row of lists.get(needKey(need)) ?? []) {
      for (const ref of system) {
        const value = (row as unknown as Record<string, unknown>)[ref];
        if (typeof value !== 'string') continue;
        if (ref === 'id') addTo(labelIds, need.typeId, value);
        else if (fieldTypeOf(schema, need.typeId, ref)?.type === 'user') peopleIds.add(value);
      }
    }
  }
  const loadedRows: RecordRow[] = [
    ...[...records.values()].filter((r): r is RecordRow => r !== null),
    ...[...lists.values()].flatMap((rows) => rows ?? []),
  ];
  for (const row of loadedRows) {
    const type = schema.types.find((t) => t.id === row.typeId);
    for (const field of type?.fields ?? []) {
      if (!Object.hasOwn(row.values, field.id)) continue;
      const value = row.values[field.id];
      if (field.type === 'reference' && field.targetTypeId && typeof value === 'string') {
        addTo(labelIds, field.targetTypeId, value);
      } else if (field.type === 'multiReference' && field.targetTypeId && Array.isArray(value)) {
        for (const id of value) if (typeof id === 'string') addTo(labelIds, field.targetTypeId, id);
      } else if (field.type === 'user' && typeof value === 'string') {
        peopleIds.add(value);
      } else if (field.type === 'legalEntity' && typeof value === 'string') {
        entityIds.add(value);
      }
    }
  }
  // A formula's `user` value may be a person or a company (the type of a `legalEntity` field).
  const formulaPeople = new Set<string>();
  for (const f of formulas.values()) idsOfValue(f.type, f.stored, labelIds, formulaPeople);
  for (const id of formulaPeople) peopleIds.add(id);
  // The people the page's person variables name (a report's `user` parameter).
  for (const name of input.personVars ?? []) {
    const vars = scope.vars ?? {};
    const value = Object.hasOwn(vars, name) ? vars[name] : null;
    if (typeof value === 'string' && UUID.test(value)) peopleIds.add(value.toLowerCase());
  }
  // The ids in the keys of report totals grouped by a reference or a person.
  for (const need of needs) {
    if (need.source !== 'records' || need.kind !== 'totals' || !need.report) continue;
    const result = totals.get(needKey(need));
    if (!result) continue;
    for (const [g, side] of [
      [need.groupBy, 'key'],
      [need.thenBy, 'key2'],
    ] as const) {
      if (g === undefined) continue;
      const field = fieldTypeOf(schema, need.typeId, g.field);
      const target = field?.targetTypeId;
      const isRef = (field?.type === 'reference' || field?.type === 'multiReference') && target;
      if (!isRef && field?.type !== 'user' && field?.type !== 'legalEntity') continue;
      for (const group of result.groups) {
        const id = group[side];
        if (typeof id !== 'string' || id === '') continue;
        if (isRef) addTo(labelIds, target, id);
        else if (field?.type === 'legalEntity') entityIds.add(id);
        else peopleIds.add(id);
      }
    }
  }
  const labels = new Map<string, Record<string, string>>();
  for (const [typeId, ids] of labelIds) {
    const found: Record<string, string> = {};
    for (const part of chunks([...ids], 200)) {
      inTime();
      try {
        Object.assign(found, await store.labels(typeId, part));
      } catch (error) {
        failOn(error);
        // a type whose labels the person may not read: its records have no name for them
      }
    }
    labels.set(typeId, found);
  }
  const people = new Map<string, string>();
  for (const part of chunks([...peopleIds], PEOPLE_IDS_MAX)) {
    inTime();
    for (const p of await listPeople(input.tenantId, { ids: part })) people.set(p.id, p.name);
  }
  // A formula value that is no person is looked up as a company.
  for (const id of formulaPeople) if (!people.has(id)) entityIds.add(id);
  if (entityIds.size > 0) inTime();
  const named = await entityNames(input.db, input.tenantId, entityIds);

  // Images, after the strict check of the fields: one budget for the whole document.
  const images = new Map<string, ImageData | null>();
  const budget = imageBudget();
  const imageAccess = { store, schema, policy };
  for (const need of needs) {
    if (need.source !== 'image') continue;
    const key = imageKey(need.ref);
    if (images.has(key)) continue;
    inTime();
    const data =
      need.ref.kind === 'logo'
        ? await loadImage(
            input.db,
            imageAccess,
            { kind: 'logo', logoFileId: input.logoFileId },
            budget,
          )
        : await loadImage(input.db, imageAccess, need.ref, budget);
    images.set(key, data);
    if (input.strict && data === null && need.ref.kind === 'field') {
      const row = await read(need.ref.typeId, need.ref.id);
      const value =
        row && Object.hasOwn(row.values, need.ref.fieldId) ? row.values[need.ref.fieldId] : null;
      const held = Array.isArray(value) ? value[need.ref.index] : undefined;
      if (typeof held === 'string' && held !== '') {
        throw new PrintStrictError('print_image_missing', [need.ref.fieldId]);
      }
    }
  }

  const t = (key: string, vars?: Record<string, string | number>) => printText(key, lang, vars);
  const texts = {
    empty: t('print:empty'),
    yes: t('print:yes'),
    no: t('print:no'),
    filesOne: t('print:filesOne'),
    filesOther: t('print:filesOther'),
    unknownEntity: t('print:unknownEntity'),
  };
  const label = (typeId: string, id: string): string | undefined => {
    const found = labels.get(typeId);
    return found && Object.hasOwn(found, id) ? found[id] : undefined;
  };
  const person = (userId: string): string | undefined => people.get(userId) || undefined;
  const entity = (id: string): string | undefined => named.get(id.toLowerCase());
  const options = { lang, timeZone, ...texts, label, person, entity };
  const format = (field: FormatField, value: unknown): string => formatValue(field, value, options);
  // As `format`, for formula values: an id that names no person may name a company.
  const formatFormula = (field: FormatField, value: unknown): string =>
    formatValue(field, value, { ...options, person: (id) => person(id) ?? entity(id) });

  const ctx: PrintCtx = {
    lang,
    timeZone,
    dir: textDir(lang),
    scope,
    recordTypes,
    record: (typeId, id) => records.get(recordKey(typeId, id)) ?? null,
    list: (need) => lists.get(needKey(need)) ?? null,
    totals: (need: PrintTotalsNeed) => totals.get(needKey(need)) ?? null,
    label,
    person,
    formula: (typeId, id, formula) => {
      const found = formulas.get(formulaKey(typeId, id, formula));
      if (!found) return null;
      return {
        text: formulaText(found.type, found.stored, formatFormula, recordTypes),
        value: found.stored,
      };
    },
    image: (ref) => images.get(imageKey(ref)) ?? null,
    t,
    format,
  };
  return { ctx, hiddenFieldIds, usedFieldIds, truncated, empty };
}
