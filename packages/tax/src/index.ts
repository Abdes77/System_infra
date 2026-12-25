// @erp/tax stands alone: relative imports only, each naming its file with the `.ts` extension,
// and no `node:` module (browser-safe). Plain `node` loads this file by type stripping, so use
// only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types. Add each new name here by name, never as a star export.

export type { CalcLine, Calculation } from './calculate.ts';
export { calculateDocument, lineNet, TaxCalcError, toDecimalString } from './calculate.ts';
export { categoryNeedsExemption, EXEMPTION_CODES, TAX_CATEGORIES } from './categories.ts';
export { countryOfVatPrefix, EU_COUNTRIES, isEuCountry, vatPrefixOf } from './countries.ts';
export type {
  DetermineInput,
  DetermineResult,
  ServicePlace,
  TaxCodeInfo,
  TaxWarning,
} from './determine.ts';
export { determineTax } from './determine.ts';
export type { NexusPeriodKind, NexusRange, NexusRuleInput, NexusTotal } from './nexus.ts';
export { nexusPeriod, nexusStatus } from './nexus.ts';
export type { SaleTaxInput, SaleTaxResult } from './sale.ts';
export { determineSaleTax } from './sale.ts';
export type { StarterCode } from './starter.ts';
export { STARTER_CHECKED_ON, starterCodes } from './starter.ts';
export type { LanguageMap, RateClass, TaxCategory } from './types.ts';
export type { VatNumberResult } from './vat-number.ts';
export { normalizeVatNumber, swedishOrgNumberOk, vatNumberShapeOk } from './vat-number.ts';
