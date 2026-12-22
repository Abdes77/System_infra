// @erp/country-packs: the country-pack format, validator, registry, lookups and tax-report
// arithmetic (design part 14). Plain `node` loads this file by type stripping, so use only
// erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types; relative imports name the file with its extension.
// A file under `src` imports only: a relative path inside `src`; a `.json` file under `../data/`
// or `../packs/` written with `with { type: 'json' }` (`../fixtures/` from `src/testing.ts` only);
// and exactly `@erp/money` or `@erp/tax`. Packs are data: JSON files under `packs/<id>/`.
// Add each new name here by name, never as a star export.

export { evaluateCondition } from './conditions.ts';
export type {
  BoxDef,
  ChartSection,
  Condition,
  CountryPack,
  DatedRate,
  FigureSelector,
  ForeignRates,
  InvoiceSection,
  LayerPack,
  LayerTaxSection,
  NexusRule,
  PackFacts,
  PackTaxCode,
  ReportDef,
  TaxSection,
} from './format.ts';
export { PACK_FORMAT } from './format.ts';
export type { PackDefaults, PackTaxCodeInfo } from './lookups.ts';
export {
  defaultsOf,
  findTaxCode,
  form1099Threshold,
  legalMentions,
  nexusRule,
  rateOn,
  reportOf,
  taxCodesOn,
} from './lookups.ts';
export type { PackAnswer, PackRegistry, RegistryIssue } from './registry.ts';
export {
  createRegistry,
  listPacks,
  PACKS,
  PackRegistryError,
  packFor,
  resolvePack,
} from './registry.ts';
export type { TaxFigure, TaxReportLine } from './report.ts';
export { evaluateTaxReport } from './report.ts';
export type { PackIssue, PackIssueCode } from './validate.ts';
export { PACK_ISSUE_CODES, validatePack } from './validate.ts';
export type {
  AccountKind,
  AccountRoleKey,
  EinvoiceFormat,
  Engine,
  ExportFormat,
  FactKey,
  NumberToken,
  Provider,
  PurchaseKind,
  Regime,
  ReportLineKey,
  TaxReason,
  UsRegion,
  VatRole,
} from './vocabulary.ts';
export {
  ACCOUNT_KINDS,
  ACCOUNT_ROLE_KEYS,
  EINVOICE_FORMATS,
  ENGINES,
  EXPORT_FORMATS,
  FACT_KEYS,
  NUMBER_TOKENS,
  PROVIDERS,
  PURCHASE_KINDS,
  RATE_CLASSES,
  REGIMES,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
  TAX_REASONS,
  US_REGIONS,
  VAT_ROLES,
} from './vocabulary.ts';
