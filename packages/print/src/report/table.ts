// `report.table` (design part 10, 4.3), the exemplar of the report definitions: totals of one
// record type grouped by one or two fields, as a `table` node with a key column per grouping and
// a column per measure, then a column per calculated column (formulas over the measures of the row,
// ./calc.ts), a foot from a second, ungrouped total, and the same table as a sheet. The needs, the
// model and the printed table are in ./table-model.ts, which a page reads without the parser.

import type { ResolvedRecordType } from '@erp/config';
import type { XlsxCell, XlsxSheet } from '../model.ts';
import { definePrint, type PrintCtx, type PrintTotalsGroup } from '../walk.ts';
import { invalidCount, planCalculated } from './calc.ts';
import { calculatedCell } from './calc-eval.ts';
import {
  currenciesOf,
  fieldHeading,
  isMoneyList,
  keyCell,
  measureHeading,
  moneyCell,
  type ReportDef,
} from './common.ts';
import { type TableSettings, tableSettingsDef } from './settings/table.ts';
import { asOfRows } from './shared.ts';
import {
  calcHeadings,
  keyOf,
  printTable,
  tableCalcMeasures,
  tableModel,
  tableNeeds,
} from './table-model.ts';

export { tableNeeds } from './table-model.ts';

type TableDef = ReportDef<TableSettings>;

/** The calculated columns of the settings, planned for the person's record types. */
const plannedOf = (settings: TableSettings, recordTypes: readonly ResolvedRecordType[]) =>
  planCalculated(settings.calculated ?? [], tableCalcMeasures(settings, recordTypes));

/**
 * The calculated columns of the settings with issues, for the person's record types: they print
 * empty cells, and the export counts them (`calculatedInvalid`, `calculatedIssues`).
 */
export function tableCalculatedInvalid(
  settings: TableSettings,
  recordTypes: readonly ResolvedRecordType[],
): number {
  return invalidCount(plannedOf(settings, recordTypes));
}

/**
 * The sheet of a table: the same columns and rows, with numbers as numbers, money as money and
 * dates as dates. A money measure with more than one currency gets one column per currency. It has
 * every row up to the limit, also where paper needs one for the foot, and says when there are more.
 */
function tableSheet(settings: TableSettings, ctx: PrintCtx): XlsxSheet {
  const model = tableModel(settings, ctx, plannedOf(settings, ctx.recordTypes));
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
      ...model.keys.map((_, i) => (i === 0 ? ctx.t('reports:grandTotal') : null)),
      ...writers.flatMap((w) => w(model.foot ?? null)),
      ...model.calculated.map((c, i) => calculatedCell(c, model.footCalc[i] ?? null)),
    ]);
  }
  if (model.rows.length < model.groupCount) {
    const text = ctx.t('reports:firstRows', { count: model.rows.length });
    rows.push([text, ...columns.slice(1).map(() => null)]);
  }
  rows.push(...asOfRows(ctx, model.computedAt, columns.length));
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
  print: (settings, ctx) => printTable(settings, ctx, plannedOf(settings, ctx.recordTypes)),
  sheet: (settings, ctx) => ({ kind: 'sheet', sheet: tableSheet(settings, ctx) }),
});
