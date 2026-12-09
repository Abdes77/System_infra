// The shape of the VAT number of each EU state and of Northern Ireland, and one normal form for a
// number typed by a person. Shapes only, no check digits (the Swedish organisation number is the
// one exception, checked with Luhn). Pure, no clock, no I/O.
import { countryOfVatPrefix, vatPrefixOf } from './countries.ts';

// Tested on the number without its prefix. Keyed by ISO code (`GR` for Greece) and `XI`.
const SHAPES: ReadonlyMap<string, RegExp> = new Map<string, RegExp>([
  ['AT', /^U\d{8}$/],
  ['BE', /^[01]\d{9}$/],
  ['BG', /^\d{9,10}$/],
  ['CY', /^\d{8}[A-Z]$/],
  ['CZ', /^\d{8,10}$/],
  ['DE', /^\d{9}$/],
  ['DK', /^\d{8}$/],
  ['EE', /^\d{9}$/],
  ['ES', /^(?![0-9]\d{7}[0-9]$)[0-9A-Z]\d{7}[0-9A-Z]$/],
  ['FI', /^\d{8}$/],
  ['FR', /^[0-9A-HJ-NP-Z]{2}\d{9}$/],
  ['GR', /^\d{9}$/],
  ['HR', /^\d{11}$/],
  ['HU', /^\d{8}$/],
  ['IE', /^(?:\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/],
  ['IT', /^\d{11}$/],
  ['LT', /^(?:\d{9}|\d{12})$/],
  ['LU', /^\d{8}$/],
  ['LV', /^\d{11}$/],
  ['MT', /^\d{8}$/],
  ['NL', /^\d{9}B\d{2}$/],
  ['PL', /^\d{10}$/],
  ['PT', /^\d{9}$/],
  ['RO', /^[1-9]\d{1,9}$/],
  ['SE', /^\d{10}01$/],
  ['SI', /^\d{8}$/],
  ['SK', /^\d{10}$/],
  ['XI', /^(?:\d{9}|\d{12}|GD\d{3}|HA\d{3})$/],
]);

/** True when `number` (without its prefix) has the shape of a VAT number of `country`. */
export function vatNumberShapeOk(country: string, number: string): boolean {
  if (typeof country !== 'string' || typeof number !== 'string') return false;
  return SHAPES.get(country)?.test(number) === true;
}

export type VatNumberResult =
  | { ok: true; country: string; number: string; full: string }
  | { ok: false; code: 'invalid_format' | 'unknown_country' };

const NOISE = /[\s.-]/g; // `\s` includes the no-break space and the other Unicode spaces

/** Upper case for the ASCII letters only: `ß`, `ſ` or a dotless `ı` never turn into `SS`, `S`, `I`. */
function asciiUpper(text: string): string {
  return text.replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}

/**
 * Normalizes a VAT number typed by a person: white space, dots and hyphens removed, ASCII upper case,
 * the prefix split off and the shape checked. `country` is the ISO code (`GR` for Greece) or `XI`.
 */
export function normalizeVatNumber(text: string, country?: string): VatNumberResult {
  if (typeof text !== 'string') return { ok: false, code: 'invalid_format' };
  const cleaned = asciiUpper(text.replace(NOISE, ''));
  if (cleaned === '') return { ok: false, code: 'invalid_format' };

  let iso: string;
  let rest: string;
  if (country !== undefined) {
    const prefix = vatPrefixOf(country);
    if (prefix === null) return { ok: false, code: 'unknown_country' };
    iso = country;
    if (cleaned.startsWith(prefix)) rest = cleaned.slice(prefix.length);
    else if (iso === 'GR' && cleaned.startsWith('GR')) rest = cleaned.slice(2);
    else rest = cleaned;
  } else {
    const letters = cleaned.slice(0, 2);
    if (!/^[A-Z]{2}$/.test(letters)) return { ok: false, code: 'unknown_country' };
    const found = countryOfVatPrefix(letters === 'GR' ? 'EL' : letters);
    if (found === null) return { ok: false, code: 'unknown_country' };
    iso = found;
    rest = cleaned.slice(2);
  }

  if (!vatNumberShapeOk(iso, rest)) return { ok: false, code: 'invalid_format' };
  return { ok: true, country: iso, number: rest, full: `${vatPrefixOf(iso)}${rest}` };
}

/** A Swedish organisation number (ten digits, the last a Luhn check digit), spaces and one `-` allowed. */
export function swedishOrgNumberOk(text: string): boolean {
  if (typeof text !== 'string') return false;
  const digits = text.replace(/\s/g, '').replace('-', '');
  if (!/^\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    let d = digits.charCodeAt(i) - 48;
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
