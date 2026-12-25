// The figures of a chart in an answer, from the totals the server computed: which fields the query
// names, the names of the groups, one column per measure and what can be drawn. No React here, and
// no number is computed: the values are those of the server.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText } from '@erp/i18n';
import { FIELD_TYPES } from '@erp/records/model';
import { formatDate, formatMoney, formatNumber } from '../../../fields/format.ts';
import type { AskPart, TotalsGroupState } from '../../../hooks.ts';
import { chartData, type Series } from '../../chart/query.ts';
import { bindScope, fieldOf, type ListField } from '../../list/query.ts';

export type ChartPart = Extract<AskPart, { kind: 'chart' }>;
export type ChartQuery = ChartPart['query'];

/** Longest name in the drawing; the figures say it whole. */
const DRAWN_NAME = 16;

export interface FigureTexts {
  count: string;
  sum(field: string): string;
  avg(field: string): string;
  /** The label of a system field. */
  system(ref: string): string;
  quarter(quarter: number, year: number): string;
  atLeast(count: string): string;
  none: string;
  notAvailable: string;
}

/**
 * The query with the page variables of its own scope bound into its filter, as the chart block binds
 * them: the record store knows only the user and the time.
 */
export function askedQuery(query: ChartQuery): ChartQuery {
  if (!query.filter || !query.scope) return query;
  const filter = bindScope(query.filter, { user: { id: null }, now: '', ...query.scope });
  return filter ? { ...query, filter } : query;
}

export interface ChartFields {
  /** The fields of `groupBy` and `thenBy`, in this order. */
  groups: { field: ListField; period?: NonNullable<ChartQuery['groupBy']>['period'] }[];
  /** One per measure; null for a count. */
  measures: (ListField | null)[];
}

/** Null when the query names a field the person does not have: then nothing is asked. */
export function chartFields(type: ResolvedRecordType, query: ChartQuery): ChartFields | null {
  const out: ChartFields = { groups: [], measures: [] };
  for (const g of [query.groupBy, query.thenBy]) {
    if (!g) continue;
    const field = fieldOf(type, g.field);
    if (!field) return null;
    out.groups.push({ field, ...(g.period ? { period: g.period } : {}) });
  }
  for (const m of query.measures) {
    if (m.fn === 'count') {
      out.measures.push(null);
      continue;
    }
    const field = fieldOf(type, m.field);
    if (!field || !FIELD_TYPES[field.field.type].totalable) return null;
    out.measures.push(field);
  }
  return out.measures.length > 0 ? out : null;
}

export function fieldLabel(field: ListField, lang: string, texts: FigureTexts): string {
  return field.system
    ? texts.system(field.ref)
    : pickText(field.name ?? {}, lang) || field.field.key;
}

/** A period is named by its first day (`YYYY-MM-DD`). */
function periodText(day: string, period: string, lang: string, texts: FigureTexts): string {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return texts.notAvailable;
  const year = at.getUTCFullYear();
  if (period === 'quarter') return texts.quarter(Math.floor(at.getUTCMonth() / 3) + 1, year);
  if (period !== 'month' && period !== 'year') return formatDate(day, lang);
  return new Intl.DateTimeFormat(lang, {
    year: 'numeric',
    ...(period === 'month' ? { month: 'short' } : {}),
    timeZone: 'UTC',
  }).format(at);
}

/** The name of one key of a grouping; `words` is what `useValuesWords` said for it. */
function keyName(
  key: TotalsGroupState['key'] | undefined,
  period: string | undefined,
  words: string | null | undefined,
  lang: string,
  texts: FigureTexts,
): string {
  if (key === null || key === undefined || key === '') return texts.none;
  if (period) return periodText(String(key), period, lang, texts);
  return words ?? texts.notAvailable;
}

export interface Column {
  key: string;
  label: string;
  /** One text per group. */
  cells: string[];
}

export interface Drawn {
  kind: ChartPart['chart'];
  series: Series[];
  rows: ReturnType<typeof chartData>['rows'];
  seriesName(series: Series): string;
}

export interface Figures {
  /** The names of the measures, in the order of the query. */
  measures: string[];
  /** The fields grouped by; empty without a grouping. */
  fields: string[];
  /** One name per group. */
  names: string[];
  columns: Column[];
  /** Null when there are only figures. */
  drawn: Drawn | null;
}

export interface FiguresInput {
  query: ChartQuery;
  chart: ChartPart['chart'];
  fields: ChartFields;
  groups: readonly TotalsGroupState[];
  /** What was said of the keys of each grouping, one list per grouping. */
  words: readonly (readonly (string | null)[])[];
  capped: boolean;
  lang: string;
  texts: FigureTexts;
}

const cut = (name: string) => {
  const points = [...name];
  return points.length > DRAWN_NAME ? `${points.slice(0, DRAWN_NAME - 1).join('')}…` : name;
};

export function chartFigures(input: FiguresInput): Figures {
  const { query, fields, groups, words, lang, texts } = input;
  const names = groups.map((g, i) =>
    fields.groups
      .map((f, at) => keyName(at === 0 ? g.key : g.key2, f.period, words[at]?.[i], lang, texts))
      .join(', '),
  );
  const measures = query.measures.map((m, i) => {
    const field = fields.measures[i];
    if (!field) return texts.count;
    const label = fieldLabel(field, lang, texts);
    return m.fn === 'avg' ? texts.avg(label) : texts.sum(label);
  });
  // Each measure is split by currency on its own, as the chart block splits its one.
  const split = measures.map((_, i) =>
    chartData(
      groups.map((g, at) => ({ key: at, values: [g.values[i] ?? null] })),
      (at) => cut(names[at as number] ?? ''),
    ),
  );
  const headed = (label: string, s: Series) => (s.currency ? `${label} (${s.currency})` : label);
  const columns = split.flatMap((data, i): Column[] => {
    const label = measures[i] ?? '';
    // Money without any value has no currency, and still its column.
    const series: Series[] = data.series.length > 0 ? data.series : [{ key: 'value' }];
    const atLeast = input.capped && query.measures[i]?.fn === 'count';
    return series.map((s) => ({
      key: `${i}:${s.key}`,
      label: headed(label, s),
      cells: data.rows.map((row) => {
        const v = row[s.key];
        if (typeof v !== 'number') return '—';
        if (s.currency) return formatMoney({ currency: s.currency, amount: v }, lang);
        return atLeast ? texts.atLeast(formatNumber(v, lang)) : formatNumber(v, lang);
      }),
    }));
  });

  const first = split[0];
  let drawn: Drawn | null = null;
  if (first && query.groupBy && groups.length > 1) {
    const values = first.rows.flatMap((row) =>
      first.series.flatMap((s) => (typeof row[s.key] === 'number' ? [row[s.key] as number] : [])),
    );
    // A pie has one ring of positive parts: anything else it would hide.
    const noPie =
      first.series.length > 1 || values.some((v) => v < 0) || values.every((v) => v === 0);
    if (values.length > 0) {
      drawn = {
        kind: input.chart === 'pie' && noPie ? 'bar' : input.chart,
        series: first.series,
        rows: first.rows,
        seriesName: (s) => cut(headed(measures[0] ?? '', s)),
      };
    }
  }
  return {
    measures,
    fields: fields.groups.map((f) => fieldLabel(f.field, lang, texts)),
    names,
    columns,
    drawn,
  };
}
