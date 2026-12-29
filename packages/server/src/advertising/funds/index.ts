/**
 * Prepaid advertising money (track TADY): what the rest of the platform may use of it.
 *
 * `bookEntry`, `lockFunding`, `ledgerOf`, `LedgerError`, `LedgerEntry` and `paidDays` are for
 * `packages/server/src/finder/money/` (part 39) only. It books the kind `shared` and no other, and
 * calls `lockFunding` before it locks its own tables (Q41.529).
 */
export { type FundsAlarm, type FundsAlarmCode, setFundsAlarm } from './alarm.ts';
export { bookEntry, ledgerOf, lockFunding } from './book.ts';
export { paidDays } from './coverage.ts';
export {
  FundsNotSettledError,
  type FundsNotSettledReason,
  fundsUnsettled,
  hasFunds,
  settleFundsForDeletion,
} from './deletion.ts';
export { type FundsDeps, FundsError, type FundsErrorCode } from './deps.ts';
export { type FeeSource, feeOf, feeOfTenant, resolveFee, setFeeOverride } from './fee.ts';
export { INVOICE_KIND as FUNDS_INVOICE_KIND } from './invoice.ts';
export { registerFundsJobs } from './job.ts';
export { splitLoss } from './loss.ts';
export { budgetInForce, createFundsPort, fundsSummary, startFundsPort } from './port.ts';
export {
  beginRefunds,
  continueRefund,
  type RefundAnswer,
  refundableMinor,
} from './refund.ts';
export { openRefunds, type RefundCause, type RefundRow } from './refund-rows.ts';
export { type BudgetInput, type SetBudgetResult, setBudget } from './set-budget.ts';
export { isSpendOpen, type LastDay, lastDays, type SpendFacts, spendOpen } from './spend.ts';
export {
  adjustFunds,
  checkInvoiced,
  compareSpend,
  type FundsOverview,
  fundsOverview,
  fundsRows,
  type InvoicedMonth,
  type LedgerRowOut,
  ledgerSpendOf,
  type SpendDifference,
  staffRefund,
} from './staff.ts';
export { stopFunds } from './stop.ts';
export { type LedgerEntry, LedgerError } from './types.ts';
