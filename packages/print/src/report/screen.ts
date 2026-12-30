// @erp/print/report/screen: what a page draws the report blocks from (QU10.8). The same needs,
// models and printed nodes that write the PDF and the spreadsheet, without the formula parser and
// checker, the writers (`html`, `xlsx`, `email`) and the zip library
// (packages/print/test/report/screen-entry.test.ts). A table with calculated columns takes their
// plans as an argument: the page loads `planCalculated` lazily from `@erp/print/report`
// only when the block has one, over `tableCalcMeasures`.
export type { Expr } from '@erp/records/expr';
export {
  type CalcCtx,
  type CalcMeasure,
  type CalcPlan,
  type CalcRow,
  type CalculatedFormat,
  type CalcValue,
  calculatedCell,
  calculatedText,
  evalCalculated,
  invalidCount,
  type PlanIssue,
  type PlannedCalculated,
} from './calc-eval.ts';
export {
  CHART_WIDTH_PX,
  type ChartModel,
  chartModel,
  chartNeeds,
  pieSeriesText,
  printChart,
} from './chart.ts';
export {
  fieldHeading,
  isMoneyList,
  keyCell,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  nameText,
  periodText,
  type ReportField,
  type ReportGroupPeriod,
  reportField,
  valueText,
} from './common.ts';
export {
  type CompareModel,
  type CompareNeeds,
  compareModel,
  compareNeeds,
  printCompare,
  type Slot,
} from './compare.ts';
export { exportPaper, reportExport } from './export.ts';
export {
  type ListModel,
  listCap,
  listModel,
  listNeed,
  printList,
  REPORT_LIST_PDF_ROWS,
  REPORT_LIST_XLSX_ROWS,
} from './list.ts';
export { type ItemValue, itemValue, paramsNeeds, printParams } from './params.ts';
export {
  type PivotModel,
  type PivotNeeds,
  pivotModel,
  pivotNeeds,
  printPivot,
} from './pivot.ts';
export {
  type KeyColumn,
  keyOf,
  printTable,
  type TableModel,
  tableCalcMeasures,
  tableModel,
  tableNeeds,
} from './table-model.ts';
