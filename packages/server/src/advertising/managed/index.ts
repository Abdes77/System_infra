// What the other packages may use of managed advertising accounts (track TADM); `@erp/server` gives it on.
export { accountName } from './account-name.ts';
export type { DepositFact } from './deposit-amount.ts';
export { putIn } from './deposit-amount.ts';
export { leftMinor } from './deposit-loss.ts';
export {
  maySettle,
  writeOffReading,
  writeOffRoom,
} from './deposit-settle.ts';
export { type BalanceRow, moneyOf } from './deposit-store.ts';
export {
  type InvoiceInput,
  type InvoiceVerdict,
  type InvoiceWhy,
  judgeInvoice,
} from './invoice-rules.ts';
export { type PlatformLink, platformLink } from './links.ts';
export { instant } from './look-times.ts';
export {
  DETAIL_MEMBERS,
  type DetailMember,
  REQUIRED_MEMBERS,
} from './members.ts';
export { proofOf } from './page-proof-rules.ts';
export { REQUEST_REASONS, type RequestReason } from './reasons.ts';
export {
  REQUEST_STATES,
  type RequestRow,
  type RequestState,
} from './request.ts';
export {
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  PLATFORM_RULES,
} from './rules.ts';
export {
  type ManagedSettings,
  type SettingKey,
  settingOf,
  settingSchemas,
} from './settings.ts';
export {
  managedSpendingRefusal,
  registerInvoiceComparison,
  type SpendingRefusal,
} from './spending-gate.ts';
export {
  type AdsTaskCode,
  endAdsTask,
  putAdsTask,
  TASKS,
  taskRule,
  taskText,
} from './tasks.ts';
export { managedText } from './text.ts';
export { tradeOf, trades } from './trades.ts';
