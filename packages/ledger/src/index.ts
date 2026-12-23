// @erp/ledger stands alone: relative imports only, each naming its file with the `.ts` extension,
// and no `node:` module (browser-safe). Plain `node` loads this file by type stripping, so use
// only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types. Add each new name here by name, never as a star export.

export type { AccountRole, ChartInput, ChartIssue, ReportLine } from './accounts.ts';
export {
  ACCOUNT_KINDS,
  ACCOUNT_ROLES,
  accountNumberOk,
  checkChart,
  kindFitsReportLine,
  normalSide,
  REPORT_LINES,
  reportLine,
} from './accounts.ts';
export { cp437Decode, cp437Encode } from './cp437.ts';
export type { EntryIssue, EntryLine, EntryTotals } from './entry.ts';
export { checkEntry, entryTotals, mergeLines, reverseLines } from './entry.ts';
export type {
  BalanceSheetReport,
  BalanceSheetSums,
  IncomeStatementReport,
  ReportSection,
  StatementFormat,
} from './reports.ts';
export {
  balanceSheetReport,
  incomeStatementReport,
  reportRangeIssue,
  trialBalanceReport,
} from './reports.ts';
export type { InvoicePostingInput } from './rules/invoice.ts';
export { invoiceEntry } from './rules/invoice.ts';
export type { PaymentPostingInput } from './rules/payment.ts';
export { paymentEntry, settlementLine } from './rules/payment.ts';
export type { AccountMap, RuleIssue, RuleResult } from './rules/types.ts';
export type {
  SieBalance,
  SieExport,
  SieFile,
  SieIssue,
  SieTrans,
  SieVoucher,
} from './sie.ts';
export { parseSie, writeSie4 } from './sie.ts';
export type {
  BalanceSheet,
  DayRange,
  IncomeStatement,
  LedgerAccount,
  RangeSplit,
  Section,
  SumRow,
  TrialBalance,
  TrialBalanceRow,
} from './sums.ts';
export {
  addSums,
  balanceSheet,
  incomeStatement,
  runningBalance,
  splitRange,
  trialBalance,
} from './sums.ts';
export type { AccountKind, LanguageMap, Side } from './types.ts';
export type { EcInputRow, EcRow, VatFigure, VatRole } from './vat.ts';
export { ecSalesList, wholeUnits } from './vat.ts';
