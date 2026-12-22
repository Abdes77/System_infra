// Fixed cases of `determinePurchaseTax` (design part 17, D16, section 4.1 rule 4). The codes are
// fictitious fixtures, not a country's list; each expected value is derived by hand from the four
// rules. `vat-run.ts` runs every case in happy-dom and in node.
import type { DeterminePurchaseInput, PurchaseCode, PurchaseKind } from '../src/index.ts';
import type { BasicsCase } from './math-cases.ts';

function mk(
  id: string,
  code: string,
  category: string,
  rateClass: string,
  rate: string,
  kind: PurchaseKind | null,
): PurchaseCode {
  return { id, code, category, rateClass, rate, kind };
}

// Domestic codes (the supplier's VAT) and codes that are not category S.
const S25 = mk('s25', 'S25', 'S', 'standard', '25', null);
const S12 = mk('s12', 'S12', 'S', 'reduced', '12', null);
const Z0 = mk('z0', 'Z0', 'Z', 'zero', '0', null);
const E0 = mk('e0', 'E0', 'E', 'exempt', '0', null);
// Self-assessed codes (category AE, rate 0, a purchase kind).
const PEG25 = mk('peg25', 'PEG25', 'AE', 'standard', '0', 'eu_goods');
const PEG12 = mk('peg12', 'PEG12', 'AE', 'reduced', '0', 'eu_goods');
const PES25 = mk('pes25', 'PES25', 'AE', 'standard', '0', 'eu_services');
const PNS25 = mk('pns25', 'PNS25', 'AE', 'standard', '0', 'non_eu_services');
const PIM25 = mk('pim25', 'PIM25', 'AE', 'standard', '0', 'import');
const PIM12 = mk('pim12', 'PIM12', 'AE', 'reduced', '0', 'import');
const PRG25 = mk('prg25', 'PRG25', 'AE', 'standard', '0', 'domestic_reverse_goods');
const PRS25 = mk('prs25', 'PRS25', 'AE', 'standard', '0', 'domestic_reverse_services');

// There is no `eu_services` code of rate class `reduced`, so that lookup gives null.
const LIVE: readonly PurchaseCode[] = [PEG25, PEG12, PES25, PNS25, PIM25, PIM12, PRG25, PRS25];
const RATES: Readonly<Record<string, string>> = { standard: '25', reduced: '12' };

function find(kind: PurchaseKind, rateClass: string): PurchaseCode | null {
  return LIVE.find((c) => c.kind === kind && c.rateClass === rateClass) ?? null;
}
function selfRate(rateClass: string): string | null {
  return RATES[rateClass] ?? null;
}
function noSelfRate(): string | null {
  return null;
}
// A lookup that no rule may need in that case: calling it fails the test.
function findNever(): PurchaseCode | null {
  throw new Error('find must not be called here');
}
function selfRateNever(): string | null {
  throw new Error('selfRate must not be called here');
}

type Supplier = DeterminePurchaseInput['supplier'];
const DOMESTIC: Supplier = { sameCountry: true, inEu: true };
const EU: Supplier = { sameCountry: false, inEu: true };
const NON_EU: Supplier = { sameCountry: false, inEu: false };
const UNKNOWN: Supplier = { sameCountry: null, inEu: null };

function input(
  supplier: Supplier,
  supply: 'goods' | 'services',
  chosen: PurchaseCode,
  lookups: Partial<Pick<DeterminePurchaseInput, 'find' | 'selfRate'>> = {},
): DeterminePurchaseInput {
  return { supplier, supply, chosen, find, selfRate, ...lookups };
}

export const DETERMINE_CASES: readonly BasicsCase[] = [
  // Rule 1: a chosen code whose category is not S is kept, whatever the supplier's country.
  {
    why: 'rule 1: a zero-rate code from a domestic supplier is kept as chosen, no lookup',
    fn: 'determinePurchaseTax',
    args: [input(DOMESTIC, 'goods', Z0, { find: findNever, selfRate: selfRateNever })],
    expected: { value: { ok: true, code: Z0, selfRate: null, reason: 'chosen' } },
  },
  {
    why: 'rule 1: an exempt code is kept as chosen although the supplier country is unknown',
    fn: 'determinePurchaseTax',
    args: [input(UNKNOWN, 'services', E0, { find: findNever, selfRate: selfRateNever })],
    expected: { value: { ok: true, code: E0, selfRate: null, reason: 'chosen' } },
  },
  {
    why: 'rule 1: a zero-rate code from a supplier outside the EU is kept, not turned into import',
    fn: 'determinePurchaseTax',
    args: [input(NON_EU, 'goods', Z0, { find: findNever, selfRate: selfRateNever })],
    expected: { value: { ok: true, code: Z0, selfRate: null, reason: 'chosen' } },
  },
  {
    why: 'rule 1 and 4: a chosen domestic_reverse_goods code is kept with the standard self rate 25',
    fn: 'determinePurchaseTax',
    args: [input(DOMESTIC, 'goods', PRG25, { find: findNever })],
    expected: { value: { ok: true, code: PRG25, selfRate: '25', reason: 'chosen' } },
  },
  {
    why: 'rule 1 and 4: a chosen domestic_reverse_services code is kept, even from an EU supplier',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'services', PRS25, { find: findNever })],
    expected: { value: { ok: true, code: PRS25, selfRate: '25', reason: 'chosen' } },
  },
  {
    why: 'rule 4: a kept self-assessed code without a live S rate of its class is no_self_rate',
    fn: 'determinePurchaseTax',
    args: [input(DOMESTIC, 'services', PRS25, { find: findNever, selfRate: noSelfRate })],
    expected: { value: { ok: false, issue: 'no_self_rate' } },
  },
  // Rule 2: the supplier's country decides; a domestic supplier keeps the chosen code.
  {
    why: 'rule 2: an S code with the supplier country unknown is supplier_country_required',
    fn: 'determinePurchaseTax',
    args: [input(UNKNOWN, 'goods', S25, { find: findNever, selfRate: selfRateNever })],
    expected: { value: { ok: false, issue: 'supplier_country_required' } },
  },
  {
    why: 'rule 2: a domestic supplier keeps S25, reason domestic, no self rate looked up',
    fn: 'determinePurchaseTax',
    args: [input(DOMESTIC, 'goods', S25, { find: findNever, selfRate: selfRateNever })],
    expected: { value: { ok: true, code: S25, selfRate: null, reason: 'domestic' } },
  },
  {
    why: 'rule 2: a domestic supplier with inEu unknown still keeps the reduced S12 code',
    fn: 'determinePurchaseTax',
    args: [
      input({ sameCountry: true, inEu: null }, 'services', S12, {
        find: findNever,
        selfRate: selfRateNever,
      }),
    ],
    expected: { value: { ok: true, code: S12, selfRate: null, reason: 'domestic' } },
  },
  // Rule 3: a foreign supplier gives the code of the kind and the chosen code's rate class.
  {
    why: 'rule 3: a foreign supplier with inEu unknown is supplier_country_required',
    fn: 'determinePurchaseTax',
    args: [
      input({ sameCountry: false, inEu: null }, 'goods', S25, {
        find: findNever,
        selfRate: selfRateNever,
      }),
    ],
    expected: { value: { ok: false, issue: 'supplier_country_required' } },
  },
  {
    why: 'rule 3: goods from another EU state take the eu_goods code PEG25 and self rate 25',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'goods', S25)],
    expected: { value: { ok: true, code: PEG25, selfRate: '25', reason: 'eu_goods' } },
  },
  {
    why: 'rule 3: reduced-rate goods from another EU state take PEG12 and self rate 12',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'goods', S12)],
    expected: { value: { ok: true, code: PEG12, selfRate: '12', reason: 'eu_goods' } },
  },
  {
    why: 'rule 3: services from another EU state take the eu_services code PES25',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'services', S25)],
    expected: { value: { ok: true, code: PES25, selfRate: '25', reason: 'eu_services' } },
  },
  {
    why: 'rule 3: services from outside the EU take the non_eu_services code PNS25',
    fn: 'determinePurchaseTax',
    args: [input(NON_EU, 'services', S25)],
    expected: { value: { ok: true, code: PNS25, selfRate: '25', reason: 'non_eu_services' } },
  },
  {
    why: 'rule 3: goods from outside the EU take the import code PIM25',
    fn: 'determinePurchaseTax',
    args: [input(NON_EU, 'goods', S25)],
    expected: { value: { ok: true, code: PIM25, selfRate: '25', reason: 'import' } },
  },
  {
    why: 'rule 3: reduced-rate goods from outside the EU take the import code PIM12 and rate 12',
    fn: 'determinePurchaseTax',
    args: [input(NON_EU, 'goods', S12)],
    expected: { value: { ok: true, code: PIM12, selfRate: '12', reason: 'import' } },
  },
  {
    why: 'rule 3: no eu_services code of rate class reduced is no_code_for_kind',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'services', S12, { selfRate: selfRateNever })],
    expected: { value: { ok: false, issue: 'no_code_for_kind' } },
  },
  // Rule 4 and the order of the rules.
  {
    why: 'rule order: a missing code is reported before a missing self rate',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'services', S12, { selfRate: noSelfRate })],
    expected: { value: { ok: false, issue: 'no_code_for_kind' } },
  },
  {
    why: 'rule 4: EU goods whose standard self rate is not live are no_self_rate',
    fn: 'determinePurchaseTax',
    args: [input(EU, 'goods', S25, { selfRate: noSelfRate })],
    expected: { value: { ok: false, issue: 'no_self_rate' } },
  },
  {
    why: 'rule 4: import goods whose self rate is not live are no_self_rate',
    fn: 'determinePurchaseTax',
    args: [input(NON_EU, 'goods', S12, { selfRate: noSelfRate })],
    expected: { value: { ok: false, issue: 'no_self_rate' } },
  },
];
