// Starter tax codes a tenant installs with one click. Rules are code and rates are tenant data
// (design D11): this is only the first set of rows. Pure, no clock, no I/O.

import { EU_COUNTRIES } from './countries.ts';
import type { LanguageMap, RateClass, TaxCategory } from './types.ts';

/** The day the rates below were read (`YYYY-MM-DD`). */
export const STARTER_CHECKED_ON = '2026-12-08';

export interface StarterCode {
  code: string;
  name: LanguageMap;
  category: TaxCategory;
  rateClass: RateClass;
  exemptionCode?: string;
  exemptionText?: LanguageMap;
  rates: { validFrom: string; rate: string }[];
}

/** a rate unchanged since before 2000 gets this day */
const OLD = '2000-01-01';

/** Standard rate in force on `STARTER_CHECKED_ON` and the day it took effect. */
const STANDARD_RATES: Record<string, { rate: string; validFrom: string }> = {
  AT: { rate: '20', validFrom: OLD },
  BE: { rate: '21', validFrom: OLD },
  BG: { rate: '20', validFrom: OLD },
  CY: { rate: '19', validFrom: '2014-01-13' },
  CZ: { rate: '21', validFrom: '2013-01-01' },
  DE: { rate: '19', validFrom: '2007-01-01' },
  DK: { rate: '25', validFrom: OLD },
  EE: { rate: '24', validFrom: '2025-07-01' },
  ES: { rate: '21', validFrom: '2012-09-01' },
  FI: { rate: '25.5', validFrom: '2024-09-01' },
  FR: { rate: '20', validFrom: '2014-01-01' },
  GR: { rate: '24', validFrom: '2016-06-01' },
  HR: { rate: '25', validFrom: '2012-03-01' },
  HU: { rate: '27', validFrom: '2012-01-01' },
  IE: { rate: '23', validFrom: '2021-03-01' },
  IT: { rate: '22', validFrom: '2013-10-01' },
  LT: { rate: '21', validFrom: '2009-09-01' },
  LU: { rate: '17', validFrom: '2024-01-01' },
  LV: { rate: '21', validFrom: '2012-07-01' },
  MT: { rate: '18', validFrom: '2004-01-01' },
  NL: { rate: '21', validFrom: '2012-10-01' },
  PL: { rate: '23', validFrom: '2011-01-01' },
  PT: { rate: '23', validFrom: '2011-01-01' },
  RO: { rate: '21', validFrom: '2025-08-01' },
  SE: { rate: '25', validFrom: OLD },
  SI: { rate: '22', validFrom: '2013-07-01' },
  SK: { rate: '23', validFrom: '2025-01-01' },
};

/** The text pair of a code that is used in both languages, or in English only. */
interface Words {
  name: LanguageMap;
  exemptionText?: LanguageMap;
}

const SWEDEN_NO_VAT: Record<'E' | 'AE' | 'K' | 'G' | 'O', Words> = {
  E: {
    name: { sv: 'Undantagen från moms', en: 'Exempt from VAT' },
    exemptionText: {
      sv: 'Undantagen från skatteplikt enligt mervärdesskattelagen (2023:200)',
      en: 'Exempt from VAT under the Swedish VAT Act (2023:200)',
    },
  },
  AE: {
    name: { sv: 'Omvänd betalningsskyldighet', en: 'Reverse charge' },
    exemptionText: { sv: 'Omvänd betalningsskyldighet', en: 'Reverse charge' },
  },
  K: {
    name: { sv: 'Gemenskapsintern varuleverans', en: 'Intra-Community supply of goods' },
    exemptionText: {
      sv: 'Gemenskapsintern varuleverans, artikel 138 i mervärdesskattedirektivet',
      en: 'Intra-Community supply of goods, Article 138 of the VAT Directive',
    },
  },
  G: {
    name: { sv: 'Export utanför EU', en: 'Export outside the EU' },
    exemptionText: {
      sv: 'Export av varor utanför EU, undantagen från skatteplikt',
      en: 'Export of goods outside the EU, exempt from VAT',
    },
  },
  O: {
    name: { sv: 'Utanför momsens tillämpningsområde', en: 'Outside the scope of VAT' },
    exemptionText: {
      sv: 'Omsättning utanför Sverige, ingen svensk moms',
      en: 'Supply outside Sweden, not subject to Swedish VAT',
    },
  },
};

const EXEMPTION_CODE_OF: Record<'E' | 'AE' | 'K' | 'G' | 'O', string> = {
  E: 'VATEX-EU-132',
  AE: 'VATEX-EU-AE',
  K: 'VATEX-EU-IC',
  G: 'VATEX-EU-G',
  O: 'VATEX-EU-O',
};

const NO_VAT_ORDER = ['AE', 'K', 'G', 'O'] as const;

function pct(rate: string): string {
  return `${rate} %`;
}

function noVatCode(
  category: 'E' | 'AE' | 'K' | 'G' | 'O',
  validFrom: string,
  withSwedish: boolean,
): StarterCode {
  const words = SWEDEN_NO_VAT[category];
  const pick = (map: LanguageMap): LanguageMap => (withSwedish ? { ...map } : { en: map.en! });
  return {
    code: category,
    name: pick(words.name),
    category,
    rateClass: 'none',
    exemptionCode: EXEMPTION_CODE_OF[category],
    exemptionText: pick(words.exemptionText!),
    rates: [{ validFrom, rate: '0' }],
  };
}

function swedishSet(): StarterCode[] {
  const standard = (code: string, rate: string, rateClass: RateClass): StarterCode => ({
    code,
    name: { sv: `Moms ${pct(rate)}`, en: `VAT ${pct(rate)}` },
    category: 'S',
    rateClass,
    rates: [{ validFrom: OLD, rate }],
  });
  return [
    standard('S25', '25', 'standard'),
    standard('S12', '12', 'reduced'),
    standard('S6', '6', 'reduced2'),
    {
      code: 'Z',
      name: { sv: 'Nollskattesats', en: 'Zero rate' },
      category: 'Z',
      rateClass: 'zero',
      rates: [{ validFrom: OLD, rate: '0' }],
    },
    noVatCode('E', OLD, true),
    noVatCode('AE', OLD, true),
    noVatCode('K', OLD, true),
    noVatCode('G', OLD, true),
    noVatCode('O', OLD, true),
  ];
}

function otherSet(country: string): StarterCode[] {
  const standard = STANDARD_RATES[country]!;
  return [
    {
      code: `S${standard.rate.replace('.', '_')}`,
      name: { en: `VAT ${pct(standard.rate)}` },
      category: 'S',
      rateClass: 'standard',
      rates: [{ validFrom: standard.validFrom, rate: standard.rate }],
    },
    ...NO_VAT_ORDER.map((category) => noVatCode(category, OLD, false)),
  ];
}

/**
 * The starter codes of an EU member state; `[]` for anything else. Every call builds new
 * objects all the way down, so a caller may change what it got.
 */
export function starterCodes(country: string): StarterCode[] {
  if (typeof country !== 'string' || !EU_COUNTRIES.includes(country)) return [];
  return country === 'SE' ? swedishSet() : otherSet(country);
}
