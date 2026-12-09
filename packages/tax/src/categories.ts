// EU tax categories (UNCL5305 subset used by EN 16931) and the exemption reason codes (VATEX).
// Pure, no clock, no I/O. The VATEX codes are the identifiers of the EN 16931 VATEX code list
// published by the European Commission (CEF eInvoicing); only the identifiers are listed here.

import type { TaxCategory } from './types.ts';

/** The nine categories, in the order of the design: `S Z E AE K G O L M`. */
export const TAX_CATEGORIES: readonly TaxCategory[] = Object.freeze([
  'S',
  'Z',
  'E',
  'AE',
  'K',
  'G',
  'O',
  'L',
  'M',
] as TaxCategory[]);

/** Exemption reason codes of the EN 16931 VATEX list (`VATEX-EU-…`). */
export const EXEMPTION_CODES: readonly string[] = Object.freeze([
  'VATEX-EU-79-C',
  'VATEX-EU-132',
  'VATEX-EU-132-1A',
  'VATEX-EU-132-1B',
  'VATEX-EU-132-1C',
  'VATEX-EU-132-1D',
  'VATEX-EU-132-1E',
  'VATEX-EU-132-1F',
  'VATEX-EU-132-1G',
  'VATEX-EU-132-1H',
  'VATEX-EU-132-1I',
  'VATEX-EU-132-1J',
  'VATEX-EU-132-1K',
  'VATEX-EU-132-1L',
  'VATEX-EU-132-1M',
  'VATEX-EU-132-1N',
  'VATEX-EU-132-1O',
  'VATEX-EU-132-1P',
  'VATEX-EU-132-1Q',
  'VATEX-EU-143',
  'VATEX-EU-143-1A',
  'VATEX-EU-143-1B',
  'VATEX-EU-143-1C',
  'VATEX-EU-143-1D',
  'VATEX-EU-143-1E',
  'VATEX-EU-143-1F',
  'VATEX-EU-143-1FA',
  'VATEX-EU-143-1G',
  'VATEX-EU-143-1H',
  'VATEX-EU-143-1I',
  'VATEX-EU-143-1J',
  'VATEX-EU-143-1K',
  'VATEX-EU-143-1L',
  'VATEX-EU-144',
  'VATEX-EU-146-1E',
  'VATEX-EU-148',
  'VATEX-EU-148-A',
  'VATEX-EU-148-B',
  'VATEX-EU-148-C',
  'VATEX-EU-148-D',
  'VATEX-EU-148-E',
  'VATEX-EU-148-F',
  'VATEX-EU-148-G',
  'VATEX-EU-151',
  'VATEX-EU-151-1A',
  'VATEX-EU-151-1AA',
  'VATEX-EU-151-1B',
  'VATEX-EU-151-1C',
  'VATEX-EU-151-1D',
  'VATEX-EU-151-1E',
  'VATEX-EU-153',
  'VATEX-EU-159',
  'VATEX-EU-309',
  'VATEX-EU-AE',
  'VATEX-EU-D',
  'VATEX-EU-F',
  'VATEX-EU-G',
  'VATEX-EU-I',
  'VATEX-EU-IC',
  'VATEX-EU-J',
  'VATEX-EU-O',
]);

const NEEDS_EXEMPTION: ReadonlySet<TaxCategory> = new Set<TaxCategory>(['E', 'AE', 'K', 'G', 'O']);

/** True for the categories without VAT that must carry an exemption reason: `E AE K G O`. */
export function categoryNeedsExemption(category: TaxCategory): boolean {
  return NEEDS_EXEMPTION.has(category);
}
