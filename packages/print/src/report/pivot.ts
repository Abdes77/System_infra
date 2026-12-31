// `report.pivot` (design part 10, 4.3): a cross table of one measure, a row per value of the
// rows field and a column per value of the columns field, with row and column totals. Columns
// past `maxColumns` add up in one column "Other" (count and sum; an average there is empty). The
// cells come from one two-level total, the order of the columns and the column totals from a
// second total grouped by the columns, the row totals from a third by the rows, and the grand
// total from an ungrouped fourth, as the settings ask.

import type { DocNode, XlsxCell, XlsxSheet } from '../model.ts';
import { PRINT_LIMITS } from '../model.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintMeasureValue,
  type PrintNeedsEnv,
  type PrintTotalsNeed,
  type Scope,
} from '../walk.ts';
import {
  currenciesOf,
  fieldHeading,
  isMoneyList,
  keyCell,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureText,
  moneyCell,
  type ReportDef,
  reportField,
} from './common.ts';
import { type PivotSettings, pivotSettingsDef } from './settings/pivot.ts';
import {
  addValues,
  asOfRows,
  ctxEnv,
  frame,
  groupOf,
  keyId,
  oldestTime,
  titleOf,
  totalsBase,
} from './shared.ts';

type PivotDef = ReportDef<PivotSettings>;

export interface PivotNeeds {
  /** Rows by columns: the cells. */
  cells: PrintTotalsNeed;
  /** By columns: the order of the columns and the column totals. */
  columns: PrintTotalsNeed;
  /** By rows, with `rowTotals`. */
  rows: PrintTotalsNeed | null;
  /** Ungrouped, with `rowTotals` and `columnTotals`: the corner. */
  total: PrintTotalsNeed | null;
}

/** The totals needs of the settings, all with `report: true`; `null` for an unknown range field. */
export function pivotNeeds(
  settings: PivotSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): PivotNeeds | null {
  const base = totalsBase(settings, scope, env);
  if (!base) return null;
  return {
    cells: { ...base, groupBy: groupOf(settings.rows), thenBy: groupOf(settings.columns) },
    columns: { ...base, groupBy: groupOf(settings.columns) },
    rows: settings.rowTotals ? { ...base, groupBy: groupOf(settings.rows) } : null,
    total: settings.rowTotals && settings.columnTotals ? { ...base } : null,
  };
}

type Key = string | number | boolean | null;

export interface PivotModel {
  title: string;
  measure: MeasureColumn;
  rowField: ReturnType<typeof reportField>;
  columnField: ReturnType<typeof reportField>;
  rowKeys: Key[];
  /** The shown columns, in the store's order. */
  columnKeys: Key[];
  hasOther: boolean;
  /** The value of a cell; `undefined` where no group exists. */
  cell(row: Key, column: Key): PrintMeasureValue | undefined;
  other(row: Key): PrintMeasureValue | undefined;
  rowTotal(row: Key): PrintMeasureValue | undefined;
  /** The foot: a value per shown column, "Other", and the corner; `undefined` without totals. */
  foot:
    | {
        columns: (PrintMeasureValue | undefined)[];
        other: PrintMeasureValue | undefined;
        total: PrintMeasureValue | undefined;
      }
    | undefined;
  computedAt: string | undefined;
}

export function pivotModel(settings: PivotSettings, ctx: PrintCtx): PivotModel {
  const needs = pivotNeeds(settings, ctx.scope, ctxEnv(ctx));
  const cellsResult = needs ? ctx.totals(needs.cells) : null;
  const columnsResult = needs ? ctx.totals(needs.columns) : null;
  const rowsResult = needs?.rows ? ctx.totals(needs.rows) : null;
  const totalResult = needs?.total ? ctx.totals(needs.total) : null;
  // Without the cells or the order of the columns there is no table, only its frame.
  const ok = cellsResult !== null && columnsResult !== null;
  const fn = settings.measure.fn;

  const rowKeys: Key[] = [];
  const seenRows = new Set<string>();
  const cells = new Map<string, PrintMeasureValue | undefined>();
  for (const g of ok ? cellsResult.groups : []) {
    if (!seenRows.has(keyId(g.key))) {
      seenRows.add(keyId(g.key));
      rowKeys.push(g.key);
    }
    cells.set(`${keyId(g.key)}|${keyId(g.key2)}`, g.values[0]);
  }

  const allColumns = ok ? columnsResult.groups : [];
  const shown = allColumns.slice(0, settings.maxColumns);
  const rest = allColumns.slice(settings.maxColumns);
  const rowTotals = new Map<string, PrintMeasureValue | undefined>();
  for (const g of rowsResult?.groups ?? []) rowTotals.set(keyId(g.key), g.values[0]);

  const footValues = settings.columnTotals && ok;
  return {
    title: titleOf(settings.title, ctx),
    measure: measureColumn(ctx.recordTypes, settings.typeId, settings.measure),
    rowField: reportField(ctx.recordTypes, settings.typeId, settings.rows.field),
    columnField: reportField(ctx.recordTypes, settings.typeId, settings.columns.field),
    rowKeys,
    columnKeys: shown.map((g) => g.key),
    hasOther: rest.length > 0,
    cell: (row, column) => cells.get(`${keyId(row)}|${keyId(column)}`),
    other: (row) => {
      const values: (PrintMeasureValue | undefined)[] = [];
      for (const g of rest) values.push(cells.get(`${keyId(row)}|${keyId(g.key)}`));
      return rest.length > 0 && values.some((v) => v !== undefined)
        ? addValues(fn, values)
        : undefined;
    },
    rowTotal: (row) => rowTotals.get(keyId(row)),
    foot: footValues
      ? {
          columns: shown.map((g) => g.values[0]),
          other:
            rest.length > 0
              ? addValues(
                  fn,
                  rest.map((g) => g.values[0]),
                )
              : undefined,
          total: settings.rowTotals ? totalResult?.groups[0]?.values[0] : undefined,
        }
      : undefined,
    computedAt: oldestTime(cellsResult, columnsResult, rowsResult, totalResult),
  };
}

/** Every value of the table, for deciding how the sheet writes money. */
function allValues(model: PivotModel): (PrintMeasureValue | undefined)[] {
  const out: (PrintMeasureValue | undefined)[] = [];
  for (const r of model.rowKeys) {
    for (const c of model.columnKeys) out.push(model.cell(r, c));
    out.push(model.other(r), model.rowTotal(r));
  }
  if (model.foot) out.push(...model.foot.columns, model.foot.other, model.foot.total);
  return out;
}

export function printPivot(settings: PivotSettings, ctx: PrintCtx): DocNode {
  const model = pivotModel(settings, ctx);
  const m = model.measure;
  const text = (v: PrintMeasureValue | undefined) => measureText(ctx, m, v ?? null);
  const columns = [
    fieldHeading(ctx, model.rowField),
    ...model.columnKeys.map((k) => keyText(ctx, model.columnField, settings.columns.period, k)),
    ...(model.hasOther ? [ctx.t('reports:other')] : []),
    ...(settings.rowTotals ? [ctx.t('reports:grandTotal')] : []),
  ];
  const footRows = model.foot ? 1 : 0;
  // A printed table holds at most `PRINT_LIMITS.tableRows` rows, its foot included.
  const rowKeys = model.rowKeys.slice(0, PRINT_LIMITS.tableRows - footRows);
  const cut = rowKeys.length < model.rowKeys.length;
  const table: DocNode & { kind: 'table' } = {
    kind: 'table',
    headerColumns: 1,
    columns,
    rows: rowKeys.map((r) => [
      keyText(ctx, model.rowField, settings.rows.period, r),
      ...model.columnKeys.map((c) => text(model.cell(r, c))),
      ...(model.hasOther ? [text(model.other(r))] : []),
      ...(settings.rowTotals ? [text(model.rowTotal(r))] : []),
    ]),
    align: columns.map((_, i) => (i === 0 ? ('start' as const) : ('end' as const))),
  };
  if (model.foot) {
    table.foot = [
      [
        ctx.t('reports:grandTotal'),
        ...model.foot.columns.map(text),
        ...(model.hasOther ? [text(model.foot.other)] : []),
        ...(settings.rowTotals ? [text(model.foot.total)] : []),
      ],
    ];
  }
  const content: DocNode[] = [table];
  if (cut) {
    const text = ctx.t('reports:firstRows', { count: rowKeys.length });
    content.push({ kind: 'text', text, style: 'muted' });
  }
  return frame(ctx, model.title, content, model.computedAt);
}

/** The same cross table as a sheet; money is one currency per sheet, else the printed text. */
function pivotSheet(settings: PivotSettings, ctx: PrintCtx): XlsxSheet {
  const model = pivotModel(settings, ctx);
  const m = model.measure;
  const currencies = currenciesOf(allValues(model));
  const single = currencies.length <= 1;
  const cell = (v: PrintMeasureValue | undefined): XlsxCell => {
    if (m.hidden || v === undefined || v === null) return null;
    if (isMoneyList(v)) {
      if (!single) return measureText(ctx, m, v);
      return v[0] ? moneyCell(v[0]) : null;
    }
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const columns: XlsxSheet['columns'] = [
    { title: fieldHeading(ctx, model.rowField) },
    ...model.columnKeys.map((k) => ({
      title: keyText(ctx, model.columnField, settings.columns.period, k),
    })),
    ...(model.hasOther ? [{ title: ctx.t('reports:other') }] : []),
    ...(settings.rowTotals ? [{ title: ctx.t('reports:grandTotal') }] : []),
  ];
  // Every row: a sheet has room for more than a total has groups.
  const rows: XlsxCell[][] = model.rowKeys.map((r) => [
    keyCell(ctx, model.rowField, settings.rows.period, r),
    ...model.columnKeys.map((c) => cell(model.cell(r, c))),
    ...(model.hasOther ? [cell(model.other(r))] : []),
    ...(settings.rowTotals ? [cell(model.rowTotal(r))] : []),
  ]);
  if (model.foot) {
    rows.push([
      ctx.t('reports:grandTotal'),
      ...model.foot.columns.map(cell),
      ...(model.hasOther ? [cell(model.foot.other)] : []),
      ...(settings.rowTotals ? [cell(model.foot.total)] : []),
    ]);
  }
  rows.push(...asOfRows(ctx, model.computedAt, columns.length));
  return {
    name: model.title !== '' ? model.title : ctx.t('reports:sheet.pivot'),
    columns,
    rows,
  };
}

export const reportPivot = definePrint<PivotSettings, PivotDef>({
  ...pivotSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => {
    const needs = pivotNeeds(settings, scope, env);
    if (!needs) return [];
    return [
      needs.cells,
      needs.columns,
      ...(needs.rows ? [needs.rows] : []),
      ...(needs.total ? [needs.total] : []),
    ];
  },
  print: (settings, ctx) => printPivot(settings, ctx),
  sheet: (settings, ctx) => ({ kind: 'sheet', sheet: pivotSheet(settings, ctx) }),
});
