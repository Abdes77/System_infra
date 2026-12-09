// The 27 member states of the European Union and their VAT prefixes. Pure, no clock, no I/O.
// Greece is `GR` (ISO 3166) here and `EL` as a VAT prefix; Northern Ireland (`XI`) has a VAT
// prefix for goods but is not an EU country.

/** The 27 EU member states, ISO 3166 alpha-2, sorted. */
export const EU_COUNTRIES: readonly string[] = Object.freeze([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
]);

const EU_SET: ReadonlySet<string> = new Set(EU_COUNTRIES);

/** True for an EU member state code in upper case (`'se'` and `'XI'` are false). */
export function isEuCountry(code: string): boolean {
  return typeof code === 'string' && EU_SET.has(code);
}

/** The VAT prefix of a country: the code itself, `EL` for `GR`, `XI` for `XI`, else `null`. */
export function vatPrefixOf(country: string): string | null {
  if (typeof country !== 'string') return null;
  if (country === 'GR') return 'EL';
  if (country === 'XI') return 'XI';
  return EU_SET.has(country) ? country : null;
}

/** The country of a VAT prefix: `EL` is `GR`, `XI` is `XI`; `GR` and unknown prefixes are `null`. */
export function countryOfVatPrefix(prefix: string): string | null {
  if (typeof prefix !== 'string') return null;
  if (prefix === 'EL') return 'GR';
  if (prefix === 'XI') return 'XI';
  if (prefix === 'GR') return null;
  return EU_SET.has(prefix) ? prefix : null;
}
