// Is this number a person's? The register or VAT number of a one-person business can be the owner's
// personal number, and that is never read into a profile (docs/design/part-45.md section 6).
//
// Written from the rules the authorities publish:
// - Sweden: Skatteverket, "Personnummer" (SKV 704) and "Samordningsnummer" (day + 60); lag (2022:1697)
//   om samordningsnummer. The VAT number of a sole trader is `SE`, the personal number and `01`.
// - Denmark: CPR-kontoret, "Personnummeret i CPR" and "Personnumre uden kontrolciffer (modulus 11
//   kontrol)" on cpr.dk: valid numbers without a right check digit are given since 2007.
// - Norway: Skatteetaten, folkeregisterhåndboken § 2-2 (birth number, and D number with day + 40), and
//   folkeregisterforskriften § 2-2-1. From 2032 numbers with another first check digit are given; this
//   file does not know them yet.
// - Finland: Digi- ja väestötietovirasto (dvv.fi), "Henkilötunnus" and its reform of 2023 (more signs
//   for a century). The numbers 900 to 999, given for a time only, count as well.
// - VAT numbers: the European Commission's table of the structure of VAT numbers (VIES) and the tax
//   authorities: Agencia Tributaria (NIF: digits or `K`, `L`, `M`, NIE: `X`, `Y`, `Z`), Finanční správa
//   (DIČ of a person: the birth number, or 9 digits; `jsvat` also takes three digits more, and the
//   person's number is in there all the same), НАП (ЕГН and the numbers of foreigners: 10 digits, a
//   legal entity has 9), Valsts ieņēmumu dienests (the personal code starts with 0 to 3), Autoridade
//   Tributária (Portal das Finanças and the OECD's sheet "Portugal TIN": 1, 2 or 3 is a person, 45 a person
//   who lives abroad), Revenue (numbers since 2013: after the check letter `A` for a person, `H` for others).
//   In Portugal and Ireland the rule is the careful one: rather one value too many left out.
//
// Where the form does not tell, `personalVatNumber` answers `false`, and that is no proof that the
// number is not a person's. In Croatia (OIB) and Italy (partita IVA) a person's number and a legal
// entity's have the same form; so have the Irish numbers without a second letter, and the Dutch
// numbers from before 2020, where a sole trader's holds the citizen service number (BSN). No other
// country is told apart by form either.

/** A number is far shorter, however it is spaced. */
const MAX_CHARS = 40;

/** Capitals without blanks, invisible characters, dots and slashes; every dash is `-`. */
function compact(text: string): string {
  if (text.length > MAX_CHARS) return '';
  return text
    .replace(/[\s\p{Cf}./]/gu, '')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .toUpperCase();
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** `year` may be its last two digits: 2000 was a leap year, so only 29 February 1900 passes wrongly. */
function isDate(day: number, month: number, year: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const last = month === 2 && leap ? 29 : (DAYS[month - 1] ?? 0);
  return day >= 1 && day <= last;
}

/** The two digits at `at`. */
const pair = (digits: string, at: number): number => Number(digits.slice(at, at + 2));

function swedish(text: string): boolean {
  const digits = /^(?:18|19|20)?(\d{10})$/.exec(text.replace(/[-+]/g, ''))?.[1];
  if (digits === undefined) return false;
  const month = pair(digits, 2);
  const day = pair(digits, 4);
  if (month < 1 || month > 12) return false;
  if (!((day >= 1 && day <= 31) || (day >= 61 && day <= 91))) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const n = Number(digits[i]) * (i % 2 === 0 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

function danish(text: string): boolean {
  const digits = text.replace(/-/g, '');
  return /^\d{10}$/.test(digits) && isDate(pair(digits, 0), pair(digits, 2), pair(digits, 4));
}

const NORWAY_FIRST = [3, 7, 6, 1, 8, 9, 4, 5, 2, 1];
const NORWAY_SECOND = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2, 1];

function norwegian(text: string): boolean {
  const digits = text.replace(/-/g, '');
  if (!/^\d{11}$/.test(digits)) return false;
  const day = pair(digits, 0);
  if (!isDate(day > 40 ? day - 40 : day, pair(digits, 2), pair(digits, 4))) return false;
  return [NORWAY_FIRST, NORWAY_SECOND].every(
    (weights) => weights.reduce((sum, w, i) => sum + w * Number(digits[i]), 0) % 11 === 0,
  );
}

const FINLAND_CHECK = '0123456789ABCDEFHJKLMNPRSTUVWXY';

function finnish(text: string): boolean {
  const found = /^(\d{6})([-+A-FU-Y])(\d{3})([0-9A-Y])$/.exec(text);
  if (found === null) return false;
  const [, date = '', sign = '', serial = '', check] = found;
  const century = sign === '+' ? 1800 : /[A-F]/.test(sign) ? 2000 : 1900;
  if (!isDate(pair(date, 0), pair(date, 2), century + pair(date, 4))) return false;
  return FINLAND_CHECK[Number(date + serial) % 31] === check;
}

const CHECKS = { SE: swedish, DK: danish, NO: norwegian, FI: finnish };

/** True when the text, blanks and separators apart, is a personal number of that country (ISO code) by form, date and check digit. */
export function personalNumber(text: string, country: 'SE' | 'DK' | 'NO' | 'FI'): boolean {
  return CHECKS[country](compact(text));
}

/** True when a VAT number that is right (with prefix, compact) can be a natural person's. */
export function personalVatNumber(vat: string): boolean {
  const number = compact(vat).replace(/-/g, '');
  const sweden = /^SE(\d{10})01$/.exec(number)?.[1];
  if (sweden !== undefined) return swedish(sweden);
  return /^(?:ES[\dKLMXYZ]|CZ\d{9,10}(?:\d{3})?$|BG\d{10}$|LV[0-3]|PT(?:[1-3]|45)|IE\d{7}[A-Z]A$)/.test(
    number,
  );
}
