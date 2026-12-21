# T15J contract: `determineSaleTax` and the nexus arithmetic in `@erp/tax`

Written by the planning agent from `docs/design/part-15.md`, section "Country packs re-cut
(9 December 2026)", R2 and R3, and `autobuild/SPEC.md` (Q15.110 to Q15.114). Every step of the
track builds against this file; where the design leaves a detail open, this file settles it, and the
documents step copies those settlements into `docs/DECISIONS.md`. The planning agent's checks
(`autobuild/steps/t15j-checks.mjs`) test exactly these rules.

## 1. The package rules that still hold

`packages/tax/src/index.ts`, head comment, and the probes of `test/edge.node.test.ts` and
`test/imports.test.ts`: relative imports only, each with the `.ts` extension; no `node:` module, no
package; erasable TypeScript only (no `enum`, `namespace`, parameter properties; `import type` for
types); no `Intl`, no `Date` (not even as an identifier), no `Math.random`, `crypto`, `eval`,
`process`, `globalThis`, `window`, `document`; every top-level line starts with `import`, `export`,
`const`, `function`, `type`, `interface` or a closing bracket (no work at load); `index.ts` exports
each name by name, never `export *`. `src/determine.ts` and `test/determine-cases.ts` stay
unchanged (T15T's tested contract).

## 2. `src/sale.ts`

```ts
import { type DetermineInput, type DetermineResult, determineTax, type TaxCodeInfo } from './determine.ts';

export type DetermineReason = Extract<DetermineResult, { ok: true }>['reason'];
export type DetermineIssue = Extract<DetermineResult, { ok: false }>['issue'];

export interface SaleTaxInput {
  seller: { country: string; regime: 'eu_vat' | 'us_sales_tax';
            registrations: { country: string; region?: string | null; scheme: 'vat' | 'oss' | 'us_sales_tax' }[] };
  buyer: { country: string | null; region: string | null; postalCode: string | null;
           vatNumber: string | null; vatValid: boolean | null };
  item: { supply: 'goods' | 'services'; taxClass: string | null; regionHasSalesTax?: boolean };
  chosen: TaxCodeInfo;
  find: DetermineInput['find'];
}
export type SaleTaxResult =
  | { ok: true; engine: 'pack'; code: TaxCodeInfo; reason: DetermineReason }
  | { ok: true; engine: 'provider'; jurisdiction: { country: 'US'; region: string; postalCode: string | null }; taxClass: string | null; reason: 'us_destination' }
  | { ok: true; engine: 'none'; code: TaxCodeInfo | null; reason: 'us_export' | 'us_no_sales_tax' | 'us_not_registered' }
  | { ok: false; issue: DetermineIssue | 'buyer_region_required' | 'regime_not_supported' };

export function checkSaleInput(input: SaleTaxInput): void;          // T15JS01
export function determineSaleTax(input: SaleTaxInput): SaleTaxResult; // T15JS02 (eu_vat), T15JS03 (us_sales_tax)
```

`DetermineReason`, `DetermineIssue`, `checkSaleInput` and `US_DIGITAL_TAX_CLASSES` are exported
from `src/sale.ts` for the tests only; `src/index.ts` exports `determineSaleTax`, `SaleTaxInput` and
`SaleTaxResult` (T15JS05).

```ts
export const US_DIGITAL_TAX_CLASSES: readonly string[] = Object.freeze([
  'electronically_supplied_services', 'software_as_a_service', 'digital_goods',
]);
```

These are the ids of the US pack's digital tax classes (design part 14, P7: electronically supplied
services `txcd_10000000`, software as a service `txcd_10103000`, digital goods `txcd_10201000`); the
US pack (T14U) must use exactly these ids. General goods and general services are not digital.

### 2.1 Input checks (`checkSaleInput`, Q15.111)

`determineSaleTax` calls it first. The first failing item in this order throws; `TypeError` for a
missing part, `RangeError` for a malformed value, as `determineTax` does. "An object" means
`typeof x === 'object' && x !== null`. `COUNTRY` and `REGION` are `^[A-Z]{2}$`. *US location* means
`seller.regime === 'us_sales_tax'` and `buyer.country` is `null` or `'US'`: items 5, 6 and 9 apply
only then and their fields are ignored otherwise (an Australian region `NSW` or a long British
postcode is no error, because only a US address goes to the tax provider).

1. `input` not an object → `TypeError`.
2. `seller`, then `buyer`, then `item` not an object → `TypeError`.
3. `seller.country` not a string matching `COUNTRY` → `RangeError`; `buyer.country` neither `null`
   nor a string matching `COUNTRY` → `RangeError`.
4. `seller.regime` not `'eu_vat'` or `'us_sales_tax'` → `RangeError`.
5. US location only: `buyer.region` neither `null` nor a string matching `REGION` (so `'ca'`,
   `'CAL'`, `''` fail) → `RangeError`.
6. US location only: `buyer.postalCode` neither `null` nor a string of 1 to 10 characters
   (`length`) that is not only white space → `RangeError` (so `''`, `'   '` and `'12345-67890'`
   fail; `'12345-6789'` passes).
7. `item.supply` not `'goods'` or `'services'` → `RangeError`.
8. `item.taxClass` neither `null` nor a string that is not empty after trimming → `RangeError`.
9. US location with `buyer.region !== null` only: `item.regionHasSalesTax` absent (`undefined`) →
   `TypeError` (the caller must state the pack's `salesTax` of the state, so a missing flag never
   reaches the provider); present but not a boolean (so `null`, `'yes'`) → `RangeError`. With
   `buyer.region === null` it is not checked (the answer is `buyer_region_required`).
10. `chosen` not an object → `TypeError`; `chosen.category` not in `TAX_CATEGORIES` → `RangeError`.
11. `seller.registrations` not an array, or any index from 0 to `length - 1` not holding an object
    (a hole counts as missing: loop by index, not with `every`) → `TypeError`; then for each
    registration in order: `country` not matching `COUNTRY` → `RangeError`; `scheme` not `'vat'`,
    `'oss'` or `'us_sales_tax'` → `RangeError`; `region` neither absent, `null` nor matching
    `REGION` → `RangeError`; `scheme === 'us_sales_tax'` without a region, or `'vat'`/`'oss'` with a
    non-null region → `RangeError` (the check of `1501_tax_registrations.sql`, design R1).
12. `find` not a function → `TypeError`.

`buyer.vatNumber` and `buyer.vatValid` are not checked (as `determineTax`: anything but `true` or
`false` counts as unchecked). The input is never changed; a deeply frozen input works.

### 2.2 Regime `eu_vat` (T15JS02)

`determineTax` unchanged, on `{ seller: { country, registrations: the seller's registrations whose
scheme is not 'us_sales_tax', each as { country, scheme } }, buyer: { country, vatNumber, vatValid },
supply: item.supply, chosen, find }`. Its answer becomes `{ ok: true, engine: 'pack', code, reason }`
(the very `code` object it gave) or `{ ok: false, issue }`; its throws pass through. `item.taxClass`,
`item.regionHasSalesTax`, `buyer.region` and `buyer.postalCode` change nothing for this regime: the
caller sets `item.supply` from the pack's tax class, so a tax class whose supply is `services` is
services, and an electronically supplied service to a consumer in another member state follows rule
4 (OSS) like any other service. `find` is called exactly as `determineTax` calls it.

### 2.3 Regime `us_sales_tax` (T15JS03)

In order; `NT` below is `find('US', { category: 'O' })`, called once, `undefined` read as `null` (the
pack's `US_NT`, "no tax collected"). `find` is called for an `engine: 'none'` answer only, never
otherwise. `chosen` is not consulted beyond the checks (the provider decides exemptions).

1. `seller.country !== 'US'` → `{ ok: false, issue: 'regime_not_supported' }`.
2. `buyer.country === null` counts as `'US'` (as `determineTax` reads a missing country as domestic).
3. Buyer country other than `'US'`:
   - an EU member state (`isEuCountry`), `item.taxClass` in `US_DIGITAL_TAX_CLASSES` (whatever the
     supply) and a consumer (`vatNumber` not a string that is non-empty after trimming, or
     `vatValid === false`): `{ ok: false, issue: 'regime_not_supported' }` (digital services to EU
     consumers would owe EU VAT through non-Union OSS: out of scope);
   - otherwise `{ ok: true, engine: 'none', code: NT, reason: 'us_export' }` (goods to the EU: import
     VAT is the buyer's; a business buyer reverse-charges; other services to EU consumers; any
     other country).
4. `buyer.region === null` → `{ ok: false, issue: 'buyer_region_required' }`.
5. `item.regionHasSalesTax === false` → `{ ok: true, engine: 'none', code: NT, reason: 'us_no_sales_tax' }`.
6. No registration with `scheme === 'us_sales_tax'`, `country === 'US'` and `region ===
   buyer.region` → `{ ok: true, engine: 'none', code: NT, reason: 'us_not_registered' }`. The caller
   passes only the registrations valid on the tax day (the function has no clock).
7. Otherwise `{ ok: true, engine: 'provider', jurisdiction: { country: 'US', region: buyer.region,
   postalCode: buyer.postalCode }, taxClass: item.taxClass, reason: 'us_destination' }`.

## 3. `src/nexus.ts` (T15JS04, Q15.112, design R3)

```ts
export type NexusPeriodKind =
  | 'current_or_previous_calendar_year' | 'previous_calendar_year' | 'rolling_12_months' | 'previous_four_quarters';
export interface NexusRuleInput {           // a pack's NexusRule (design part 14, P7) is assignable to it
  salesThreshold: number | null;            // USD minor units
  transactionThreshold: number | null;
  combine: 'or' | 'and';
  period: NexusPeriodKind;
}
export interface NexusRange { from: string; to: string }                       // days YYYY-MM-DD, both included
export interface NexusTotal { range: NexusRange; sales: number; transactions: number }
export function nexusPeriod(rule: Pick<NexusRuleInput, 'period'>, day: string): NexusRange[];
export function nexusStatus(rule: NexusRuleInput, totals: readonly NexusTotal[]): { reached: boolean; range: NexusRange | null };
```

`src/index.ts` exports `nexusPeriod`, `nexusStatus` and the types `NexusRuleInput`,
`NexusPeriodKind`, `NexusRange`, `NexusTotal` (T15JS05; Q15.113 names the minimum).

A *day* is a string matching `^\d{4}-\d{2}-\d{2}$` that names a real day of the Gregorian calendar,
years 1900 to 9999 (leap year: divisible by 4 and not by 100, or by 400). Written by hand, no `Date`.
`nexusPeriod` takes days of 1901 to 9999 only, so every range it answers lies in 1900 to 9999 and
`nexusStatus` accepts it; `nexusStatus` accepts ranges of 1900 to 9999.

`nexusPeriod`: `rule` not an object → `TypeError`; `rule.period` not one of the four →
`RangeError`; `day` not a day of 1901 to 9999 → `RangeError`. With `day` = Y-M-D, a new array of new objects:

| period | ranges, in this order |
| --- | --- |
| `current_or_previous_calendar_year` | `{ Y-01-01, day }`, then `{ (Y-1)-01-01, (Y-1)-12-31 }` |
| `previous_calendar_year` | `{ (Y-1)-01-01, (Y-1)-12-31 }` |
| `rolling_12_months` | `{ the day after (Y-1)-M-D, day }`, where (Y-1)-02-29 that does not exist is read as (Y-1)-02-28 |
| `previous_four_quarters` | `{ first day of the quarter of day, one year earlier; last day of the quarter before the quarter of day }` |

Examples: `rolling_12_months` on `2026-12-20` → `2025-12-21..2026-12-20`; on `2026-12-31` →
`2026-01-01..2026-12-31`; on `2024-02-29` → `2023-03-01..2024-02-29`; on `2025-02-28` →
`2024-02-29..2025-02-28`. `previous_four_quarters` on `2026-02-10` → `2025-01-01..2025-12-31`; on
`2026-12-20` → `2025-10-01..2026-09-30`; on `2026-04-01` → `2025-04-01..2026-03-31`.

`nexusStatus` checks the whole input before it evaluates any total (a malformed second total throws
even when the first reaches the rule): `rule` not an object → `TypeError`; `salesThreshold`, then `transactionThreshold`,
neither `null` nor a non-negative safe integer → `RangeError`; `combine` not `'or'`/`'and'` →
`RangeError`; `period` not one of the four → `RangeError`; `totals` not an array, or a hole in it → `TypeError`;
then per total in order: not an object, or its `range` not an object → `TypeError`; `range.from` or
`range.to` not a day, or `from > to` → `RangeError`; `sales` not a safe integer (negative allowed:
credit notes) → `RangeError`; `transactions` not a non-negative safe integer → `RangeError`.

Per total, in the given order: `s` = `sales >= salesThreshold` when that is set, `t` =
`transactions >= transactionThreshold` when that is set; with both set the total reaches the rule
when `s || t` (`combine: 'or'`) or `s && t` (`'and'`); with one set, that one alone; with neither
set, never. The answer is `{ reached: true, range }` with the `range` object of the first total that
reaches it (the very object given), else `{ reached: false, range: null }` (also for `[]`).

## 4. The tests (Q15.114)

- Each table and its block in the runner is added by the step that first fills it (T15JS01
  `SALE_INPUT_CASES`, T15JS02 `SALE_CASES`, T15JS04 `NEXUS_CASES`); no empty table is exported
  before then.
- `packages/tax/test/sale-cases.ts`: erasable TypeScript; imports only `./determine-cases.ts`
  (`TAX_CODES`, `findIn`, `codeById` and its types). Exports:
  - `US_CODES`: `US-US_ST` (`code` `US_ST`, `S`, `standard`, country `US`, rate `'0'`), `US-US_EX`
    (`US_EX`, `E`, `none`, `'0'`), `US-US_NT` (`US_NT`, `O`, `none`, `'0'`), built like
    `TAX_CODES`; `SALE_CODES = [...TAX_CODES, ...US_CODES]`.
  - `SALE_INPUT_CASES: readonly { why: string; input: unknown; error: 'TypeError' | 'RangeError' | null }[]`
    (T15JS01): each a whole input (with its `find`) that one item of 2.1 refuses, or (`null`) a
    malformed-looking input that 2.1 lets through (the fields it ignores outside a US location).
  - `SALE_CASES: readonly SaleCase[]` (T15JS02, T15JS03, completed to at least 80 by T15JS05):
    `{ why; seller; buyer; item; chosen: <id of SALE_CODES>; catalog?: 'eu_only'; expected }`, where
    `catalog: 'eu_only'` builds `find` over `TAX_CODES` alone (so `NT` is `null`) and `expected` is
    `{ ok: true; engine: 'pack'; code: <id>; reason }`, `{ ok: true; engine: 'provider'; jurisdiction;
    taxClass; reason: 'us_destination' }`, `{ ok: true; engine: 'none'; code: <id> | null; reason }`
    or `{ ok: false; issue }`.
  - `NEXUS_CASES: readonly NexusCase[]` (T15JS04, at least 44): `{ why; kind: 'period'; period; day;
    expected: NexusRange[] | { error } }` or `{ why; kind: 'status'; rule; totals; expected: {
    reached: boolean; rangeIndex: number | null } | { error } }` (`rangeIndex`: the index in `totals`
    whose `range` is answered).
  - Every `why` is unique and not empty.
- `packages/tax/test/sale-run.ts`: `registerSaleTests(windowType: 'object' | 'undefined')`, as
  `calc-run.ts` does: one test per row of each table, each first asserting `typeof window`. A
  `SALE_CASES` row checks the answer (`toEqual`, and `toBe` on a `code` object), the exact `find`
  calls, and that the input is unchanged; an `eu_vat` row also checks that the answer and the calls
  equal those of `determineTax` on the input of 2.2.
- `packages/tax/test/sale.test.ts` (happy-dom, the `browser` project of `vitest.config.ts`) calls
  `registerSaleTests('object')`; `packages/tax/test/sale.node.test.ts`, first line
  `// @vitest-environment node`, calls `registerSaleTests('undefined')`.
- `test/edge.node.test.ts`, "has the seven files of the package": each step that adds a file under
  `src` adds its name to that list (only this edit). `test/edge.test.ts`, "exports exactly the
  seventeen runtime names": T15JS05 adds the three new names (only this edit).
- Reports: a detail a builder had to choose (builder rule 1) goes under `Settled details:` in its
  report; no step but T15JS08 edits `docs/DECISIONS.md`.
