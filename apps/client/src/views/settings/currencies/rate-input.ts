// A rate as the reader types it and as the API takes it (autobuild/SPEC.md QU06.4): text in, text
// out. Nothing here turns a rate into a JavaScript number, so no digit is ever lost. Whether the
// result is a rate at all (length, above 0) is the server's check.

export type ParsedRate = { rate: string } | { issue: 'ambiguous' | 'invalid_rate' };

const ARABIC_DECIMAL = '\u066b';
const ARABIC_GROUP = '\u066c';
/** A number with Arabic group signs, each before three digits; in its fraction there are none. */
const ARABIC_GROUPED = new RegExp(
  `^[0-9]{1,3}(${ARABIC_GROUP}[0-9]{3})+([.,][^${ARABIC_GROUP}]*)?$`,
);
/** Spaces of any width, apostrophes and the direction marks: group signs or nothing at all. */
const IGNORED = /[\s'\u2019\u200e\u200f\u061c]/gu;
/** Arabic-Indic and extended Arabic-Indic digits, which a reader of any language may type. */
const ARABIC_ZEROS = [0x0660, 0x06f0];

const INVALID: ParsedRate = { issue: 'invalid_rate' };

/** The sign the reader writes decimals with. */
const readerSign = (lang: string): string =>
  new Intl.NumberFormat(lang).formatToParts(1.1).find((p) => p.type === 'decimal')?.value ?? '.';

/** The ten digits of the reader's script, `0` to `9`. */
function digitsOf(lang: string): string[] {
  const format = new Intl.NumberFormat(lang, { useGrouping: false });
  return Array.from({ length: 10 }, (_, digit) => format.format(digit));
}

/** Every digit as `0` to `9`, the Arabic decimal sign as `.`, spaces and the like gone. */
function plain(text: string, lang: string): string {
  const own = digitsOf(lang);
  let out = '';
  for (const char of text.replace(IGNORED, '')) {
    const at = own.indexOf(char);
    const code = char.codePointAt(0) ?? 0;
    const zero = ARABIC_ZEROS.find((z) => code >= z && code <= z + 9);
    if (at >= 0) out += String(at);
    else if (zero !== undefined) out += String(code - zero);
    else out += char === ARABIC_DECIMAL ? '.' : char;
  }
  return out;
}

/** The digits of `text` without its group signs; null unless they stand in groups of three. */
function ungrouped(text: string, group: string): string | null {
  const [first = '', ...rest] = text.split(group);
  if (rest.length === 0) return first;
  const inThrees = first.length >= 1 && first.length <= 3 && rest.every((g) => g.length === 3);
  return inThrees ? first + rest.join('') : null;
}

export function parseRate(input: string, lang: string): ParsedRate {
  const typed = plain(input, lang);
  // It looks much like the Arabic decimal sign: "11\u066c25" is a slip, not 1125.
  if (typed.includes(ARABIC_GROUP) && !ARABIC_GROUPED.test(typed)) return INVALID;
  const text = typed.replaceAll(ARABIC_GROUP, '');
  if (!/^[0-9.,]+$/.test(text) || !/[0-9]/.test(text)) return INVALID;
  // The Arabic decimal sign is read as `.` (see `plain`).
  const decimal = readerSign(lang) === ',' ? ',' : '.';
  const other = decimal === '.' ? ',' : '.';
  const decimals = text.split(decimal).length - 1;
  const others = text.split(other).length - 1;

  let whole = text;
  let fraction = '';
  if (decimals > 1) return INVALID;
  if (decimals === 1) {
    const at = text.indexOf(decimal);
    fraction = text.slice(at + 1);
    // With both signs the reader's decimal sign stands last.
    if (fraction.includes(other)) return INVALID;
    const digits = ungrouped(text.slice(0, at), other);
    if (digits === null) return INVALID;
    whole = digits;
  } else if (others === 1) {
    const at = text.indexOf(other);
    fraction = text.slice(at + 1);
    // "1.234" for a reader of "1,5" may be a thousand or a fraction: never a guess.
    if (fraction.length === 3) return { issue: 'ambiguous' };
    whole = text.slice(0, at);
  } else if (others > 1) {
    const digits = ungrouped(text, other);
    if (digits === null) return INVALID;
    whole = digits;
  }
  return { rate: fraction === '' ? whole || '0' : `${whole || '0'}.${fraction}` };
}

/** The API's string in the reader's digits and decimal sign, without group signs. */
export function formatRate(rate: string, lang: string): string {
  const digits = digitsOf(lang);
  const sign = readerSign(lang);
  return rate.replace(/[0-9.]/g, (c) =>
    c === '.' ? sign : (digits['0123456789'.indexOf(c)] ?? c),
  );
}
