// @erp/print/report: the pure halves of the report blocks (design part 10, 2.22 to 2.25 and 4.3).
// No screen here: a screen block wraps these in `@erp/blocks`, the export job (server) walks them.
// A page takes the models from `@erp/print/report/screen` (./screen-entry.ts), which loads no parser;
// a model or a print half a screen needs goes there too.
//
// The pattern, as `report.table` (./table.ts, the exemplar) shows it; every other type copies it:
//
// - A report definition is `ReportDef<S>` (./common.ts): a print definition (`@erp/print/walk`)
//   plus `sheet`. It is made with `definePrint<S, ReportDef<S>>({ ...<name>SettingsDef, feature:
//   'reports.pages', needs, print, sheet })`, the feature written as a literal so the feature-key
//   check finds it (`reports.export` for `report.export`).
// - The settings half is ./settings/<name>.ts (entry `@erp/print/report/settings`: zod and
//   `@erp/config` only), labelled with `labeller('report.<name>')` so every property has `title`
//   and `x-label` `records:report.<name>.settings.<key>`; version 1; listed in
//   `reportBlockSettings`. The shared pieces (field, filter, `range`, measure, periods) are in
//   ./settings/common.ts.
// - Totals: one function builds the needs from the settings, the scope and the env (the person's
//   record types and time zone), and both `needs` (the walk's env) and `print`/`sheet` (`ctx`)
//   call it, so the loader's answer is found by the same need. Every totals need sets
//   `report: true` (exact counts; a hidden measure is `null` in its position). The filter is the
//   block's own filter with its range from `blockFilter` (./range.ts, design 2.23): `null` when the
//   range's field is unknown, and then the block reads nothing. The walk that collects the needs
//   must therefore carry `recordTypes` and `timeZone` (`PrintWalk`), the same as the context.
// - Print: a `null` totals result (refused) prints the frame (title and headings) empty; keys and
//   values are formatted with ./common.ts (`keyText`, `measureText`; periods in `ctx.lang`,
//   references by `ctx.label`, people by `ctx.person`); a field the person cannot see is absent
//   from `ctx.recordTypes` and its column prints empty; a `computedAt` adds a muted line
//   "Figures as of {time}" with the oldest time of the block's results (`oldestTime`,
//   ./shared.ts).
// - Sheet: `{ kind: 'sheet' }` for a table of its own, `{ kind: 'figures' }` for a row of the
//   shared "Figures", `{ kind: 'params' }` for "Parameters", or `null`. Cells are typed: numbers
//   as numbers, money as `{ money, currency, digits }`, dates as `{ date }`, text as text.
//   A block with such a time gives it as its last row too (`asOfRows`, ./shared.ts).
//   `buildReportSheets` (./sheets.ts) collects them with the walk's own rules.
// - Texts on paper and in sheets come from `ctx.t` with keys `reports:<key>`, in English in the
//   server's paper catalog (`packages/server/src/print/locales/en.json`, `reports`).
// - Calculated columns (`report.table`, design 2.24): ./calc.ts is the only file here that loads
//   the formula parser and checker (`planCalculated`); `evalCalculated` (./calc-eval.ts) evaluates
//   the plans on one row of measures. Columns with issues print empty and are counted (`calculatedInvalid` of
//   `buildReportSheets`, `calculatedIssues` for a PDF), the paper text `reports:calculatedInvalid`.
// - Tests to copy: packages/print/test/report/table.test.ts (settings, needs with `report: true`,
//   print, sheet, hidden column, null totals, `computedAt`, `thenBy`), with the fake context of
//   packages/print/test/blocks/fake-ctx.ts and the types of ./fixtures.ts there; a new type adds
//   itself to the lists of index.test.ts and settings-entry.test.ts.
// - The paper form of a screen (./screen.ts: `screen.figure`, `screen.chart`, `screen.text`) follows
//   the same pattern but is no report block: it is in neither `reportDefs` nor `reportBlockSettings`, and
//   the server registers it only for a page it made itself.
import type { PrintRegistry } from '../walk.ts';
import { reportChart } from './chart.ts';
import type { ReportDef } from './common.ts';
import { reportCompare } from './compare.ts';
import { reportExport } from './export.ts';
import { reportList } from './list.ts';
import { reportParams } from './params.ts';
import { reportPivot } from './pivot.ts';
import { reportTable } from './table.ts';

export {
  type CalcCtx,
  type CalcIssue,
  type CalcMeasure,
  type CalcPlan,
  type CalcRow,
  type CalculatedFormat,
  type CalcValue,
  calculatedCell,
  calculatedText,
  evalCalculated,
  invalidCount,
  type PlanCalculatedOptions,
  type PlannedCalculated,
  planCalculated,
} from './calc.ts';
export { CHART_WIDTH_PX, chartNeeds, reportChart } from './chart.ts';
export {
  isMoneyList,
  keyCell,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  moneyCell,
  periodText,
  REPORT_FORMAT_KEY,
  type ReportDef,
  type ReportField,
  type ReportFormat,
  type ReportSheet,
  reportField,
  reportFormat,
  storeMeasure,
} from './common.ts';
export { type CompareNeeds, compareNeeds, reportCompare } from './compare.ts';
export { exportPaper, reportExport } from './export.ts';
export {
  listCap,
  listNeed,
  REPORT_LIST_PDF_ROWS,
  REPORT_LIST_XLSX_ROWS,
  reportList,
} from './list.ts';
export { paramsNeeds, reportParams } from './params.ts';
export { type PivotNeeds, pivotNeeds, reportPivot } from './pivot.ts';
export {
  blockFilter,
  comparisonRange,
  periodOf,
  rangeFilter,
  withInitialPeriods,
} from './range.ts';
export {
  registerScreenBlocks,
  type ScreenChartSettings,
  type ScreenFigureSettings,
  type ScreenTextSettings,
  screenChart,
  screenDefs,
  screenFigure,
  screenText,
} from './screen.ts';
export { buildReportSheets, calculatedIssues, dataAsOfLine } from './sheets.ts';
export { reportTable, tableCalculatedInvalid, tableNeeds } from './table.ts';

/** Every report definition of this entry, in the order of design 4.3. */
export const reportDefs: readonly ReportDef<any>[] = [
  reportParams,
  reportTable,
  reportPivot,
  reportChart,
  reportCompare,
  reportList,
  reportExport,
];

/** Registers every report definition of this entry. */
export function registerReportBlocks(registry: PrintRegistry): void {
  for (const def of reportDefs) registry.register(def);
}
