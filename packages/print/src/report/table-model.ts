// What `report.table` draws and prints, without the formula parser (./screen.ts exports it): the
// totals needs, the model (columns, sorted rows, foot, calculated values) and the printed table.
// The calculated columns come in planned (`planCalculated`, ./calc.ts); ./table.ts plans them for
// paper and the sheet.

import type { ResolvedRecordType } from '@erp/config';
import { pickText } from '../blocks/common.ts';
import type { DocNode } from '../model.ts';
import { PRINT_LIMITS } from '../model.ts';
import type { PrintCtx, PrintNeedsEnv, PrintTotalsGroup, PrintTotalsNeed, Scope } from '../walk.ts';
import {
  type CalcMeasure,
  type CalcValue,
  calculatedText,
  evalCalculated,
  type PlannedCalculated,
} from './calc-eval.ts';
import {
  fieldHeading,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  type ReportField,
  type ReportGroupPeriod,
  reportField,
  sortValue,
  storeMeasure,
} from './common.ts';
import { blockFilter } from './range.ts';
import type { ReportGroup } from './settings/common.ts';
import { SORT_BY_KEY } from './settings/common.ts';
import type { TableSettings } from './settings/table.ts';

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

export interface KeyColumn {
  field: ReportField | undefined;
  period: ReportGroupPeriod | undefined;
  /** Which key of a group the column shows. */
  of: 'key' | 'key2';
}

/** What the screen, the print and the sheet of a table share: columns, rows and foot. */
export interface TableModel {
  title: string;
  keys: KeyColumn[];
  measures: MeasureColumn[];
  /** The calculated columns, planned; a column with issues has no plan and prints empty. */
  calculated: readonly PlannedCalculated[];
  /** The groups after the sort and the limit; none when the total was refused. */
  rows: PrintTotalsGroup[];
  /** How many groups the total has: more than `rows` when the limit left some out. */
  groupCount: number;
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

const columnsOf = (settings: TableSettings, recordTypes: readonly ResolvedRecordType[]) =>
  settings.measures.map((m) => measureColumn(recordTypes, settings.typeId, m));

/**
 * What `planCalculated` (./calc.ts) plans the calculated columns of the settings against, for the
 * person's record types. A page loads ./calc.ts only when the settings have a calculated column.
 */
export function tableCalcMeasures(
  settings: TableSettings,
  recordTypes: readonly ResolvedRecordType[],
): CalcMeasure[] {
  return calcMeasures(settings, columnsOf(settings, recordTypes));
}

/** The measure values of a group by measure key. */
function calcRow(settings: TableSettings, values: PrintTotalsGroup['values'] | null) {
  const row: Record<string, PrintTotalsGroup['values'][number]> = {};
  settings.measures.forEach((m, i) => {
    if (!Object.hasOwn(row, m.key)) row[m.key] = values?.[i] ?? null;
  });
  return row;
}

/**
 * The plans given for the settings. A table with calculated columns never prints without them:
 * missing plans, or plans of other columns, are an error of the caller.
 */
function plansFor(
  settings: TableSettings,
  planned: readonly PlannedCalculated[] | undefined,
): readonly PlannedCalculated[] {
  const calculated = settings.calculated ?? [];
  if (calculated.length === 0) return [];
  if (
    planned?.length !== calculated.length ||
    calculated.some((c, i) => planned[i]?.key !== c.key)
  ) {
    throw new Error('report.table: the plans of its calculated columns are missing');
  }
  return planned;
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

/**
 * The model of a table. `plans` is `planCalculated(settings.calculated, tableCalcMeasures(...))`,
 * needed only when the settings have calculated columns (without it then: throws).
 */
export function tableModel(
  settings: TableSettings,
  ctx: PrintCtx,
  plans?: readonly PlannedCalculated[],
): TableModel {
  const planned = plansFor(settings, plans);
  const field = (ref: string) => reportField(ctx.recordTypes, settings.typeId, ref);
  const keys: KeyColumn[] = [
    { field: field(settings.groupBy.field), period: settings.groupBy.period, of: 'key' },
  ];
  if (settings.thenBy) {
    keys.push({ field: field(settings.thenBy.field), period: settings.thenBy.period, of: 'key2' });
  }
  const measures = columnsOf(settings, ctx.recordTypes);
  const calcBy = calcMeasures(settings, measures);
  const calc = (values: PrintTotalsGroup['values'] | null) =>
    evalCalculated(planned, calcBy, calcRow(settings, values), ctx);
  const needs = tableNeeds(settings, ctx.scope, ctxEnv(ctx));
  const result = needs ? ctx.totals(needs.groups) : null;
  const footResult = result && needs?.foot ? ctx.totals(needs.foot) : null;
  const calcOf = new Map<PrintTotalsGroup, CalcValue[]>();
  const groupCalc = (g: PrintTotalsGroup): CalcValue[] => {
    let values = calcOf.get(g);
    if (!values) {
      values = calc(g.values);
      calcOf.set(g, values);
    }
    return values;
  };
  const rows = result
    ? sorted(settings, result.groups, planned, groupCalc).slice(0, settings.limit)
    : [];
  const foot = !settings.totalRow || !result ? undefined : (footResult?.groups[0]?.values ?? null);
  return {
    title: settings.title ? pickText(settings.title, ctx.lang) : '',
    keys,
    measures,
    calculated: planned,
    rows,
    groupCount: result?.groups.length ?? 0,
    rowCalc: rows.map(groupCalc),
    foot,
    footCalc: foot ? calc(foot) : planned.map(() => null),
    computedAt: result?.computedAt,
  };
}

export const keyOf = (g: PrintTotalsGroup, of: 'key' | 'key2') => (of === 'key' ? g.key : g.key2);

/** The headings of the calculated columns: their labels in `ctx.lang`. */
export const calcHeadings = (settings: TableSettings, ctx: PrintCtx) =>
  (settings.calculated ?? []).map((c) => pickText(c.label, ctx.lang));

/** The printed table; `planned` as in `tableModel`. */
export function printTable(
  settings: TableSettings,
  ctx: PrintCtx,
  planned?: readonly PlannedCalculated[],
): DocNode {
  const model = tableModel(settings, ctx, planned);
  // A table node holds at most `PRINT_LIMITS.tableRows` rows, its foot included.
  const footRows = model.foot !== undefined ? 1 : 0;
  const rows = model.rows.slice(0, PRINT_LIMITS.tableRows - footRows);
  const table: DocNode & { kind: 'table' } = {
    kind: 'table',
    headerColumns: model.keys.length,
    columns: [
      ...model.keys.map((k) => fieldHeading(ctx, k.field)),
      ...model.measures.map((m) => measureHeading(ctx, m)),
      ...calcHeadings(settings, ctx),
    ],
    rows: rows.map((g, r) => [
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
  // The total row counts every group: a reader must see that some have no row.
  if (rows.length < model.groupCount) {
    const text = ctx.t('reports:firstRows', { count: rows.length });
    children.push({ kind: 'text', text, style: 'muted' });
  }
  if (model.computedAt !== undefined) {
    children.push({
      kind: 'text',
      text: ctx.t('reports:asOf', { time: ctx.format({ type: 'dateTime' }, model.computedAt) }),
      style: 'muted',
    });
  }
  return { kind: 'stack', children };
}
