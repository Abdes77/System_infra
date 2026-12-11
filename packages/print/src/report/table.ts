// `report.table` (design part 10, 4.3), the exemplar of the report definitions: totals of one
// record type grouped by one or two fields, as a `table` node with a key column per grouping and
// a column per measure, then a column per calculated column (formulas over the measures of the row,
// ./calc.ts), a foot from a second, ungrouped total, and the same table as a sheet.

import type { ResolvedRecordType } from '@erp/config';
import { pickText } from '../blocks/common.ts';
import type { DocNode, XlsxCell, XlsxSheet } from '../model.ts';
import { PRINT_LIMITS } from '../model.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintNeedsEnv,
  type PrintTotalsGroup,
  type PrintTotalsNeed,
  type Scope,
} from '../walk.ts';
import {
  type CalcMeasure,
  type CalcValue,
  calculatedCell,
  calculatedText,
  evalCalculated,
  invalidCount,
  type PlannedCalculated,
  planCalculated,
} from './calc.ts';
import {
  currenciesOf,
  fieldHeading,
  isMoneyList,
  keyCell,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  moneyCell,
  type ReportDef,
  type ReportField,
  type ReportGroupPeriod,
  reportField,
  sortValue,
  storeMeasure,
} from './common.ts';
import { blockFilter } from './range.ts';
import type { ReportGroup } from './settings/common.ts';
import { SORT_BY_KEY } from './settings/common.ts';
import { type TableSettings, tableSettingsDef } from './settings/table.ts';

type TableDef = ReportDef<TableSettings>;

const groupOf = (g: ReportGroup) => ({
  field: g.field,
  ...(g.period ? { period: g.period } : {}),
});

/**
 * The totals needs of the settings: the grouped one, and the ungrouped one of the foot when
 * `totalRow` (exact, so averages are right). Both carry `report: true`. `null` when the range's
 * field is unknown to the person (`blockFilter`).
 */
export function tableNeeds(
  settings: TableSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): { groups: PrintTotalsNeed; foot: PrintTotalsNeed | null } | null {
  const own = blockFilter(settings, scope, env);
  if (!own) return null;
  const measures = settings.measures.map(storeMeasure);
  const base = {
    source: 'records',
    kind: 'totals',
    report: true,
    typeId: settings.typeId,
    ...(own.filter ? { filter: own.filter } : {}),
  } as const;
  return {
    groups: {
      ...base,
      groupBy: groupOf(settings.groupBy),
      ...(settings.thenBy ? { thenBy: groupOf(settings.thenBy) } : {}),
      measures,
    },
    foot: settings.totalRow ? { ...base, measures } : null,
  };
}

const ctxEnv = (ctx: PrintCtx): PrintNeedsEnv => ({
  recordTypes: ctx.recordTypes,
  timeZone: ctx.timeZone,
});

interface KeyColumn {
  field: ReportField | undefined;
  period: ReportGroupPeriod | undefined;
  /** Which key of a group the column shows. */
  of: 'key' | 'key2';
}

/** What the print and the sheet of a table share: the columns, the rows and the foot. */
interface TableModel {
  title: string;
  keys: KeyColumn[];
  measures: MeasureColumn[];
  /** The calculated columns, planned; a column with issues has no plan and prints empty. */
  calculated: PlannedCalculated[];
  /** The groups after the sort and the limit; none when the total was refused. */
  rows: PrintTotalsGroup[];
  /** The calculated values of each row of `rows`, in the order of `calculated`. */
  rowCalc: CalcValue[][];
  /** The values of the foot; `undefined` without `totalRow`, `null` when it was refused. */
  foot: PrintTotalsGroup['values'] | null | undefined;
  /** The calculated values of the foot, over the measures of the total row. */
  footCalc: CalcValue[];
  computedAt: string | undefined;
}

/** The measures of the settings as the calculated columns see them (the person's fields). */
function calcMeasures(settings: TableSettings, columns: readonly MeasureColumn[]): CalcMeasure[] {
  return settings.measures.map((m, i) => ({
    key: m.key,
    fn: m.fn,
    field: columns[i]?.field,
    hidden: columns[i]?.hidden ?? false,
  }));
}

/** The measure values of a group by measure key. */
function calcRow(settings: TableSettings, values: PrintTotalsGroup['values'] | null) {
  const row: Record<string, PrintTotalsGroup['values'][number]> = {};
  settings.measures.forEach((m, i) => {
    if (!Object.hasOwn(row, m.key)) row[m.key] = values?.[i] ?? null;
  });
  return row;
}

/** The calculated columns of the settings, planned for the person's record types. */
function plannedOf(settings: TableSettings, recordTypes: readonly ResolvedRecordType[]) {
  const columns = settings.measures.map((m) => measureColumn(recordTypes, settings.typeId, m));
  const measures = calcMeasures(settings, columns);
  return { columns, measures, planned: planCalculated(settings.calculated ?? [], measures) };
}

/**
 * The calculated columns of the settings with issues, for the person's record types: they print
 * empty cells, and the export counts them (`calculatedInvalid`, `calculatedIssues`).
 */
export function tableCalculatedInvalid(
  settings: TableSettings,
  recordTypes: readonly ResolvedRecordType[],
): number {
  return invalidCount(plannedOf(settings, recordTypes).planned);
}

/**
 * The order of `sort`: by a measure or a calculated column (no value last), or by the key (the
 * store's order). `calc` gives the calculated values of a group.
 */
function sorted(
  settings: TableSettings,
  groups: readonly PrintTotalsGroup[],
  calculated: readonly PlannedCalculated[],
  calc: (g: PrintTotalsGroup) => CalcValue[],
): PrintTotalsGroup[] {
  const sort = settings.sort;
  const rows = [...groups];
  if (!sort) return rows;
  const sign = sort.dir === 'desc' ? -1 : 1;
  if (sort.by === SORT_BY_KEY) {
    if (sort.dir === 'asc') return rows;
    // The store orders by key, then key2, nulls last on both levels. Reversed: the runs of one
    // key in reverse (the null key last), and within each run key2 in reverse (null key2 last),
    // so the groups of one key stay together.
    const isNull = (k: PrintTotalsGroup['key'] | undefined) => k === null || k === undefined;
    const runs: PrintTotalsGroup[][] = [];
    for (const g of rows) {
      const run = runs[runs.length - 1];
      if (run?.[0] && run[0].key === g.key) run.push(g);
      else runs.push([g]);
    }
    const within = (run: PrintTotalsGroup[]) => [
      ...run.filter((g) => !isNull(g.key2)).reverse(),
      ...run.filter((g) => isNull(g.key2)),
    ];
    return [
      ...runs.filter((r) => !isNull(r[0]?.key)).reverse(),
      ...runs.filter((r) => isNull(r[0]?.key)),
    ].flatMap(within);
  }
  const index = settings.measures.findIndex((m) => m.key === sort.by);
  const calcIndex = calculated.findIndex((c) => c.key === sort.by);
  if (index < 0 && calcIndex < 0) return rows;
  const sortKey = (g: PrintTotalsGroup): number | null => {
    if (index >= 0) return sortValue(g.values[index]);
    const v = calc(g)[calcIndex] ?? null;
    return v === null ? null : typeof v === 'number' ? v : v.amount;
  };
  const keyed = rows.map((g, i) => ({ g, i, v: sortKey(g) }));
  keyed.sort((a, b) => {
    if (a.v === null || b.v === null) {
      if (a.v === b.v) return a.i - b.i;
      return a.v === null ? 1 : -1;
    }
    return a.v === b.v ? a.i - b.i : (a.v - b.v) * sign;
  });
  return keyed.map((k) => k.g);
}

function tableModel(settings: TableSettings, ctx: PrintCtx): TableModel {
  const field = (ref: string) => reportField(ctx.recordTypes, settings.typeId, ref);
  const keys: KeyColumn[] = [
    { field: field(settings.groupBy.field), period: settings.groupBy.period, of: 'key' },
  ];
  if (settings.thenBy) {
    keys.push({ field: field(settings.thenBy.field), period: settings.thenBy.period, of: 'key2' });
  }
  const { columns: measures, measures: calcBy, planned } = plannedOf(settings, ctx.recordTypes);
  const calc = (values: PrintTotalsGroup['values'] | null) =>
    evalCalculated(planned, calcBy, calcRow(settings, values), ctx);
  const needs = tableNeeds(settings, ctx.scope, ctxEnv(ctx));
  const result = needs ? ctx.totals(needs.groups) : null;
  const footResult = result && needs?.foot ? ctx.totals(needs.foot) : null;
  // A table node holds at most `PRINT_LIMITS.tableRows` rows, its foot included.
  const footRows = settings.totalRow ? 1 : 0;
  const max = Math.min(settings.limit, PRINT_LIMITS.tableRows - footRows);
  const calcOf = new Map<PrintTotalsGroup, CalcValue[]>();
  const groupCalc = (g: PrintTotalsGroup): CalcValue[] => {
    let values = calcOf.get(g);
    if (!values) {
      values = calc(g.values);
      calcOf.set(g, values);
    }
    return values;
  };
  const rows = result ? sorted(settings, result.groups, planned, groupCalc).slice(0, max) : [];
  const foot = !settings.totalRow || !result ? undefined : (footResult?.groups[0]?.values ?? null);
  return {
    title: settings.title ? pickText(settings.title, ctx.lang) : '',
    keys,
    measures,
    calculated: planned,
    rows,
    rowCalc: rows.map(groupCalc),
    foot,
    footCalc: foot ? calc(foot) : planned.map(() => null),
    computedAt: result?.computedAt,
  };
}

const keyOf = (g: PrintTotalsGroup, of: 'key' | 'key2') => (of === 'key' ? g.key : g.key2);

/** The headings of the calculated columns: their labels in `ctx.lang`. */
const calcHeadings = (settings: TableSettings, ctx: PrintCtx) =>
  (settings.calculated ?? []).map((c) => pickText(c.label, ctx.lang));

function printTable(settings: TableSettings, ctx: PrintCtx): DocNode {
  const model = tableModel(settings, ctx);
  const table: DocNode & { kind: 'table' } = {
    kind: 'table',
    columns: [
      ...model.keys.map((k) => fieldHeading(ctx, k.field)),
      ...model.measures.map((m) => measureHeading(ctx, m)),
      ...calcHeadings(settings, ctx),
    ],
    rows: model.rows.map((g, r) => [
      ...model.keys.map((k) => keyText(ctx, k.field, k.period, keyOf(g, k.of))),
      ...model.measures.map((m, i) => measureText(ctx, m, g.values[i])),
      ...model.calculated.map((c, i) => calculatedText(ctx, c, model.rowCalc[r]?.[i] ?? null)),
    ]),
    align: [
      ...model.keys.map(() => 'start' as const),
      ...model.measures.map(() => 'end' as const),
      ...model.calculated.map(() => 'end' as const),
    ],
  };
  if (model.foot !== undefined) {
    const values = model.foot;
    table.foot = [
      [
        ...model.keys.map((_, i) => (i === 0 ? ctx.t('reports:total') : '')),
        ...model.measures.map((m, i) => (values ? measureText(ctx, m, values[i]) : '')),
        ...model.calculated.map((c, i) =>
          values ? calculatedText(ctx, c, model.footCalc[i] ?? null) : '',
        ),
      ],
    ];
  }
  const children: DocNode[] = [];
  if (model.title !== '') children.push({ kind: 'text', text: model.title, style: 'heading' });
  children.push(table);
  if (model.computedAt !== undefined) {
    children.push({
      kind: 'text',
      text: ctx.t('reports:asOf', { time: ctx.format({ type: 'dateTime' }, model.computedAt) }),
      style: 'muted',
    });
  }
  return { kind: 'stack', children };
}

/**
 * The sheet of a table: the same columns and rows, with numbers as numbers, money as money and
 * dates as dates. A money measure with more than one currency gets one column per currency.
 */
function tableSheet(settings: TableSettings, ctx: PrintCtx): XlsxSheet {
  const model = tableModel(settings, ctx);
  const columns: XlsxSheet['columns'] = model.keys.map((k) => ({
    title: fieldHeading(ctx, k.field),
  }));
  type Cells = (values: PrintTotalsGroup['values'] | null) => XlsxCell[];
  const writers: Cells[] = [];
  model.measures.forEach((m, i) => {
    const heading = measureHeading(ctx, m);
    const all = [...model.rows.map((g) => g.values[i]), ...(model.foot ? [model.foot[i]] : [])];
    const currencies = currenciesOf(all);
    const isMoney = m.field?.type === 'money' || all.some(isMoneyList);
    if (isMoney && currencies.length > 1) {
      for (const c of currencies) columns.push({ title: `${heading} (${c})` });
      writers.push((values) => {
        const v = values?.[i];
        return currencies.map((c) => {
          const amount = isMoneyList(v) ? v.find((x) => x.currency === c) : undefined;
          return !m.hidden && amount ? moneyCell(amount) : null;
        });
      });
      return;
    }
    columns.push({ title: heading });
    writers.push((values) => {
      const v = values?.[i];
      if (m.hidden || v === null || v === undefined) return [null];
      if (isMoneyList(v)) return [v[0] ? moneyCell(v[0]) : null];
      return [typeof v === 'number' && Number.isFinite(v) ? v : null];
    });
  });
  for (const title of calcHeadings(settings, ctx)) columns.push({ title });
  const rows: XlsxCell[][] = model.rows.map((g, r) => [
    ...model.keys.map((k) => keyCell(ctx, k.field, k.period, keyOf(g, k.of))),
    ...writers.flatMap((w) => w(g.values)),
    ...model.calculated.map((c, i) => calculatedCell(c, model.rowCalc[r]?.[i] ?? null)),
  ]);
  if (model.foot !== undefined) {
    rows.push([
      ...model.keys.map((_, i) => (i === 0 ? ctx.t('reports:total') : null)),
      ...writers.flatMap((w) => w(model.foot ?? null)),
      ...model.calculated.map((c, i) => calculatedCell(c, model.footCalc[i] ?? null)),
    ]);
  }
  return {
    name: model.title !== '' ? model.title : ctx.t('reports:sheet.table'),
    columns,
    rows,
  };
}

export const reportTable = definePrint<TableSettings, TableDef>({
  ...tableSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => {
    const needs = tableNeeds(settings, scope, env);
    if (!needs) return [];
    return needs.foot ? [needs.groups, needs.foot] : [needs.groups];
  },
  print: (settings, ctx) => printTable(settings, ctx),
  sheet: (settings, ctx) => ({ kind: 'sheet', sheet: tableSheet(settings, ctx) }),
});
