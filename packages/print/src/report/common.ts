// What the printing halves of the report blocks share (design part 10, 4.3): the definition and
// sheet types, the reserved member of `scope.page` that carries the export's format, how a block
// finds a field it groups or measures by (a custom field the person sees, or a system field), and
// how a group key and a measure value are written on paper and in a sheet.
import type { LocalizedText, ResolvedRecordType } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { pickText } from '../blocks/common.ts';
import type { FormatField } from '../format.ts';
import { minorDigits } from '../format.ts';
import type { XlsxCell, XlsxSheet } from '../model.ts';
import type { PrintCtx, PrintDef, PrintMeasureValue, PrintMoneyTotal } from '../walk.ts';
import type { REPORT_GROUP_PERIODS } from './settings/common.ts';

/**
 * The reserved member of `scope.page` that holds the format a report page is exported to,
 * `'pdf'` or `'xlsx'`; absent is `'pdf'` (the screen and a PDF read the same). A page cannot
 * declare it (names match `[A-Za-z][A-Za-z0-9_]*`), as `PRINT_TYPE_KEY` carries a template's type.
 */
export const REPORT_FORMAT_KEY = '$reportFormat';

export type ReportFormat = 'pdf' | 'xlsx';

/** The export format of the walk's scope: `xlsx` only when `page.$reportFormat` says so. */
export function reportFormat(scope: Scope): ReportFormat {
  const page = scope.page;
  const value = page && Object.hasOwn(page, REPORT_FORMAT_KEY) ? page[REPORT_FORMAT_KEY] : null;
  return value === 'xlsx' ? 'xlsx' : 'pdf';
}

/**
 * What a report block gives the spreadsheet: a sheet of its own, a row of the shared sheet
 * "Figures", or rows of the sheet "Parameters" (which comes first).
 */
export type ReportSheet =
  | { kind: 'sheet'; sheet: XlsxSheet }
  | { kind: 'figures'; rows: XlsxCell[][] }
  | { kind: 'params'; rows: XlsxCell[][] };

/** A print definition that also gives a spreadsheet; `null` from `sheet` gives nothing. */
export type ReportDef<S> = PrintDef<S> & {
  sheet?(settings: S, ctx: PrintCtx): ReportSheet | null;
};

export type ReportGroupPeriod = (typeof REPORT_GROUP_PERIODS)[number];

/** A field a report block reads, as the person sees it. */
export interface ReportField extends FormatField {
  id: string;
  type: string;
  name?: LocalizedText;
  /** A system field (`createdAt`, `ownerId`): its heading comes from the paper catalog. */
  system?: true;
}

const isSystemField = (id: string): id is keyof typeof SYSTEM_FIELDS =>
  Object.hasOwn(SYSTEM_FIELDS, id);

/**
 * The field `fieldRef` of type `typeId` as the person sees it: a custom field of their resolved
 * type, or a system field of a type they see. `undefined` when the type or the field is unknown
 * to them: a field they cannot see is absent from their resolved type.
 */
export function reportField(
  recordTypes: readonly ResolvedRecordType[],
  typeId: string,
  fieldRef: string,
): ReportField | undefined {
  const type = recordTypes.find((t) => t.id === typeId);
  if (!type) return undefined;
  const field = type.fields.find((f) => f.id === fieldRef);
  if (field) return field;
  if (!isSystemField(fieldRef)) return undefined;
  const system: ReportField = { id: fieldRef, type: SYSTEM_FIELDS[fieldRef].type, system: true };
  // The system `id` groups by the record itself: a reference to its own type.
  if (fieldRef === 'id') system.targetTypeId = typeId;
  return system;
}

/** The heading of a field: its name in `ctx.lang`, a system field's paper text, '' if hidden. */
export function fieldHeading(ctx: PrintCtx, field: ReportField | undefined): string {
  if (!field) return '';
  if (field.system) return ctx.t(`reports:field.${field.id}`);
  return pickText(field.name, ctx.lang);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A plain date (`YYYY-MM-DD`, a day everywhere) with `Intl` options, read in UTC. */
function intlDate(lang: string, options: Intl.DateTimeFormatOptions, date: string): string {
  const at = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return date;
  for (const tag of [lang, 'en']) {
    try {
      return new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' }).format(at);
    } catch {
      // an unknown language tag: English
    }
  }
  return date;
}

/** A period key (its first day, `YYYY-MM-DD`) as the period in `ctx.lang`. */
export function periodText(ctx: PrintCtx, period: ReportGroupPeriod, key: string): string {
  const m = DATE.exec(key);
  if (!m) return key;
  switch (period) {
    case 'day':
      return ctx.format({ type: 'date' }, key);
    case 'week':
      return ctx.t('reports:period.week', { date: ctx.format({ type: 'date' }, key) });
    case 'month':
      return intlDate(ctx.lang, { year: 'numeric', month: 'long' }, key);
    case 'quarter':
      return ctx.t('reports:period.quarter', {
        quarter: Math.floor((Number(m[2]) - 1) / 3) + 1,
        year: intlDate(ctx.lang, { year: 'numeric' }, key),
      });
    case 'year':
      return intlDate(ctx.lang, { year: 'numeric' }, key);
  }
}

/** The name of a record or a person, or the neutral words when the person may read none. */
export const nameText = (ctx: PrintCtx, name: string | undefined): string =>
  name || ctx.t('reports:notAvailable');

/**
 * The value of a field as a report prints it: as `ctx.format` prints it, but a reference and a
 * person without a name the person may read are the neutral words, never the id. Several references
 * are their names, and the words once when any of them has none (how many is not told).
 */
export function valueText(ctx: PrintCtx, field: FormatField, value: unknown): string {
  if (value === null || value === undefined) return ctx.format(field, null);
  const label = (id: unknown) =>
    field.targetTypeId ? ctx.label(field.targetTypeId, String(id)) : undefined;
  switch (field.type) {
    case 'reference':
      return nameText(ctx, label(value));
    case 'user':
      return nameText(ctx, ctx.person(String(value)));
    case 'multiReference': {
      const ids: unknown[] = Array.isArray(value) ? value : [value];
      if (ids.length === 0) return ctx.format(field, null);
      const names = ids.map(label).filter((name): name is string => !!name);
      if (names.length < ids.length) names.push(nameText(ctx, undefined));
      return names.join(', ');
    }
    default:
      return ctx.format(field, value);
  }
}

type GroupKey = string | number | boolean | null | undefined;

/**
 * A group key as printed: a period as the period, null as the paper text for empty, anything else
 * as `valueText` prints it (a reference or a person by name); '' for a field the person cannot see.
 */
export function keyText(
  ctx: PrintCtx,
  field: ReportField | undefined,
  period: ReportGroupPeriod | undefined,
  key: GroupKey,
): string {
  if (!field) return '';
  if (period && typeof key === 'string') return periodText(ctx, period, key);
  return valueText(ctx, field, key);
}

/**
 * A group key as a cell: a number as a number, a date (and a day) as a date, anything else as
 * the text it prints as; an empty cell for a field the person cannot see.
 */
export function keyCell(
  ctx: PrintCtx,
  field: ReportField | undefined,
  period: ReportGroupPeriod | undefined,
  key: GroupKey,
): XlsxCell {
  if (!field) return null;
  if (typeof key === 'number' && Number.isFinite(key) && !period) return key;
  if (
    typeof key === 'string' &&
    DATE.test(key) &&
    (period === 'day' || (!period && field.type === 'date'))
  ) {
    return { date: key };
  }
  return keyText(ctx, field, period, key);
}

export function isMoneyList(value: unknown): value is PrintMoneyTotal[] {
  return (
    Array.isArray(value) &&
    value.every(
      (m) =>
        typeof m === 'object' &&
        m !== null &&
        typeof (m as PrintMoneyTotal).currency === 'string' &&
        typeof (m as PrintMoneyTotal).amount === 'number' &&
        Number.isFinite((m as PrintMoneyTotal).amount),
    )
  );
}

/** A measure of a report block: a count, or a sum or average of a field. */
export interface ReportMeasure {
  fn: 'count' | 'sum' | 'avg';
  field?: string | undefined;
  label?: LocalizedText | undefined;
}

/** A measure as the store takes it (records.md §6.7). */
export function storeMeasure(m: ReportMeasure) {
  return m.fn === 'count' || m.field === undefined
    ? ({ fn: 'count' } as const)
    : { fn: m.fn, field: m.field };
}

/** A measure and its field as the person sees it; `hidden` when they cannot see the field. */
export interface MeasureColumn {
  measure: ReportMeasure;
  field: ReportField | undefined;
  hidden: boolean;
}

export function measureColumn(
  recordTypes: readonly ResolvedRecordType[],
  typeId: string,
  measure: ReportMeasure,
): MeasureColumn {
  if (measure.fn === 'count' || measure.field === undefined) {
    return { measure, field: undefined, hidden: false };
  }
  const field = reportField(recordTypes, typeId, measure.field);
  return { measure, field, hidden: field === undefined };
}

/** The heading of a measure: its label, else "Count", "Sum of <field>" or "Average of <field>". */
export function measureHeading(ctx: PrintCtx, c: MeasureColumn): string {
  if (c.measure.label) return pickText(c.measure.label, ctx.lang);
  if (c.measure.fn === 'count') return ctx.t('reports:measure.count');
  return ctx.t(`reports:measure.${c.measure.fn}`, { field: fieldHeading(ctx, c.field) });
}

/** An average on paper: at most two decimals (the sheet keeps the whole number). */
const AVG_DECIMALS = 2;

/** A measure value as printed; money one line per currency; '' for a hidden field. */
export function measureText(ctx: PrintCtx, c: MeasureColumn, value: unknown): string {
  if (c.hidden) return '';
  if (isMoneyList(value)) {
    if (value.length === 0) return ctx.format({ type: 'money' }, null);
    return value.map((m) => ctx.format({ type: 'money' }, m)).join('\n');
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return ctx.format({ type: 'number' }, null);
  }
  const n = c.measure.fn === 'avg' ? Number(value.toFixed(AVG_DECIMALS)) : value;
  return ctx.format({ type: 'number' }, n);
}

/** A money amount as a cell: minor units, the currency and its digits. */
export function moneyCell(m: PrintMoneyTotal): XlsxCell {
  return { money: Math.round(m.amount), currency: m.currency, digits: minorDigits(m.currency) };
}

/** The currencies of money values, each once, in code order. */
export function currenciesOf(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  for (const v of values) if (isMoneyList(v)) for (const m of v) seen.add(m.currency);
  return [...seen].sort();
}

/**
 * The value a measure sorts by: the number, or the amount of the first currency in code order;
 * `null` (sorted last) for no value.
 */
export function sortValue(value: PrintMeasureValue | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (isMoneyList(value) && value.length > 0) {
    const first = [...value].sort((a, b) => (a.currency < b.currency ? -1 : 1))[0];
    return first ? first.amount : null;
  }
  return null;
}
