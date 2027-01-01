// The options of the selects for a country, a currency and a time zone, named in the reader's
// language by the browser (`Intl`) and sorted the way that language sorts.

/** Every ISO 3166-1 alpha-2 code. */
// biome-ignore format: one line per first letter
export const COUNTRY_CODES = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY', 'BZ',
  'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ',
  'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ',
  'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET',
  'FI', 'FJ', 'FK', 'FM', 'FO', 'FR',
  'GA', 'GB', 'GD', 'GE', 'GF', 'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY',
  'HK', 'HM', 'HN', 'HR', 'HT', 'HU',
  'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT',
  'JE', 'JM', 'JO', 'JP',
  'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ',
  'LA', 'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY',
  'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ',
  'NA', 'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ',
  'OM',
  'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY',
  'QA',
  'RE', 'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ',
  'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ',
  'UA', 'UG', 'UM', 'US', 'UY', 'UZ',
  'VA', 'VC', 'VE', 'VG', 'VI', 'VN', 'VU',
  'WF', 'WS',
  'YE', 'YT',
  'ZA', 'ZM', 'ZW',
] as const;

export type Option = { value: string; label: string };

const sorted = (options: Option[], lang: string): Option[] => {
  const { compare } = new Intl.Collator(lang);
  return options.sort((a, b) => compare(a.label, b.label));
};

/** The name of a code; the code itself when there is no name or it is no code at all. */
function nameIn(names: Intl.DisplayNames, code: string): string {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The name of a country in the reader's language. */
export const countryName = (code: string, lang: string): string =>
  nameIn(new Intl.DisplayNames(lang, { type: 'region' }), code);

/** The name of a currency in the reader's language. */
export const currencyName = (code: string, lang: string): string =>
  nameIn(new Intl.DisplayNames(lang, { type: 'currency' }), code);

export function countryOptions(lang: string): Option[] {
  const names = new Intl.DisplayNames(lang, { type: 'region' });
  return sorted(
    COUNTRY_CODES.map((value) => ({ value, label: nameIn(names, value) })),
    lang,
  );
}

/** The given currency codes with their names. */
export function currencyOptions(codes: readonly string[], lang: string): Option[] {
  const names = new Intl.DisplayNames(lang, { type: 'currency' });
  return sorted(
    codes.map((value) => ({ value, label: nameIn(names, value) })),
    lang,
  );
}

/** The name of a time zone in words ("Central European Time"), without its summer or winter form. */
function zoneName(timeZone: string, lang: string): string | undefined {
  // The general form of UTC is an offset ("GMT+00:00"); its long form is a name.
  const timeZoneName = timeZone === 'UTC' ? 'long' : 'longGeneric';
  try {
    return new Intl.DateTimeFormat(lang, { timeZone, timeZoneName })
      .formatToParts()
      .find((part) => part.type === 'timeZoneName')?.value;
  } catch {
    return undefined;
  }
}

const zoneOption = (value: string, lang: string): Option => {
  const place = value.replaceAll('_', ' ');
  const name = zoneName(value, lang);
  return { value, label: name === undefined ? place : `${place} (${name})` };
};

/** The zones by language: naming over 400 of them takes too long for every key pressed in a form. */
const zones = new Map<string, Option[]>();

/**
 * Every time zone the browser knows, and `UTC`. Browsers list one name of a zone only
 * (`Asia/Calcutta`, not `Asia/Kolkata`), so a `stored` value that is not in the list is added.
 */
export function timeZoneOptions(lang: string, stored?: string): Option[] {
  let known = zones.get(lang);
  if (known === undefined) {
    const values = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
    known = sorted(
      [...values].map((value) => zoneOption(value, lang)),
      lang,
    );
    zones.set(lang, known);
  }
  if (!stored || known.some((option) => option.value === stored)) return [...known];
  return sorted([...known, zoneOption(stored, lang)], lang);
}
