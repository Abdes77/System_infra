// @erp/country-packs/testing: two small fixture packs and a registry of them, so that server tests
// of later tracks (T14K, T15, T18) do not need a real country. Test code only; nothing in `src`
// but this file imports `../fixtures/`.
import xaData from '../fixtures/xa.json' with { type: 'json' };
import xuData from '../fixtures/xu.json' with { type: 'json' };
import type { CountryPack } from './format.ts';
import { createRegistry, type PackRegistry } from './registry.ts';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * The fixture packs, deep-frozen copies of `fixtures/xa.json` and `fixtures/xu.json`:
 *
 * - `xa` (country `XA`, EUR, `Europe/Berlin`): EU VAT on the pack's own rates (`eu_vat`, engine
 *   `pack`): `S20` standard 20 % (21 % from 2027-01-01), `R10` reduced 10 %, `K` intra-EU goods
 *   (`VATEX-EU-IC`), the return `xa-vat-return` (boxes `01` to `03` sums, `04` and `05` formulas);
 * - `xu` (country `XU`, USD, `America/New_York`): US sales tax by a provider (`us_sales_tax`, engine
 *   `provider`, `stripe_tax`): `US_ST`, `US_EX`, `US_NT`, regions `CA`, `NY`, `TX` with nexus rules,
 *   the reports `xu-sales-tax-due` and `xu-1099-nec`.
 *
 * `XA` and `XU` are ISO 3166 user-assigned codes, never real countries, and they are not EU
 * countries for `isEuCountry` of `@erp/tax`: `determineTax` treats `XA` as a third country, so a
 * test of EU rules (reverse charge, OSS, intra-EU goods) needs the real `se` pack of T14S or a test
 * registry of its own.
 */
export const FIXTURE_PACKS: Readonly<{ xa: CountryPack; xu: CountryPack }> = deepFreeze({
  xa: structuredClone(xaData) as unknown as CountryPack,
  xu: structuredClone(xuData) as unknown as CountryPack,
});

/** `createRegistry` of both fixture packs; a new registry on every call. */
export function fixtureRegistry(): PackRegistry {
  return createRegistry([FIXTURE_PACKS.xa, FIXTURE_PACKS.xu]);
}
