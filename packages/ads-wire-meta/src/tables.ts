// The tables of Meta's numbers. Each file names its page, the day it was read and what it leaves
// out. What a table does not hold is null: a wrong zone or currency cannot be corrected at Meta.
import currencies from './vendor/currencies.json' with { type: 'json' };
import locales from './vendor/locales.json' with { type: 'json' };
import timezones from './vendor/timezones.json' with { type: 'json' };

const zones: Readonly<Record<string, { id: string; country: string }>> = timezones.entries;
const digits: Readonly<Record<string, number>> = currencies.digits;
const languages: Readonly<Record<string, readonly number[]>> = locales.entries;

/** Meta's number and the country of a zone given by its IANA name. */
export function zoneOf(iana: string): { id: string; country: string } | null {
  const zone = Object.hasOwn(zones, iana) ? zones[iana] : undefined;
  return zone ? { ...zone } : null;
}

/** The unit in which Meta takes budgets and bids of a currency; null when Meta does not list it. */
export function currencyUnit(code: string): 'whole' | 'hundredths' | null {
  if (currencies.whole.includes(code)) return 'whole';
  return currencies.hundredths.includes(code) ? 'hundredths' : null;
}

/** The minor digits of a currency; null when neither table knows the code. */
export function digitsOf(code: string): number | null {
  if (Object.hasOwn(digits, code)) return digits[code] ?? null;
  return currencyUnit(code) ? 2 : null;
}

/** Meta's numbers of a BCP 47 language tag; a tag without its own falls back to the shorter one. */
export function localesOf(tag: string): number[] | null {
  const parts = tag.toLowerCase().split('-');
  for (; parts.length > 0; parts.pop()) {
    const key = parts.join('-');
    if (Object.hasOwn(languages, key)) return [...(languages[key] ?? [])];
  }
  return null;
}
