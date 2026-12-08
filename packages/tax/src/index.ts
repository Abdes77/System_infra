// @erp/tax stands alone: relative imports only, each naming its file with the `.ts` extension,
// and no `node:` module (browser-safe). Plain `node` loads this file by type stripping, so use
// only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types. Add each new name here by name, never as a star export.

export { countryOfVatPrefix, EU_COUNTRIES, isEuCountry, vatPrefixOf } from './countries.ts';
export type { LanguageMap, RateClass, TaxCategory } from './types.ts';
export type { VatNumberResult } from './vat-number.ts';
export { normalizeVatNumber, swedishOrgNumberOk, vatNumberShapeOk } from './vat-number.ts';
