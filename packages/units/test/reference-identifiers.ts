// A second, plain calculation of the check digit of a 17-character identification number and of the spelling
// of an identifier, to compare the real ones with. It imports nothing and is written another way on purpose.

/** Rows of nine: a letter's value is its place in its row. */
const ROWS = 'ABCDEFGH.JKLMN.P.R.STUVWXYZ';
const DIGITS = '0123456789';

function worth(character: string): number | null {
  const digit = DIGITS.indexOf(character);
  if (digit >= 0) return digit;
  const place = character === '.' ? -1 : ROWS.indexOf(character);
  return place < 0 ? null : (place % 9) + 1;
}

/** The weight of a place, counted from 1. */
function weight(place: number): number {
  if (place <= 7) return 9 - place;
  if (place === 8) return 10;
  if (place === 9) return 0;
  return 19 - place;
}

export function referenceCheck(number: string): {
  result: 'right' | 'wrong' | 'none';
  expected: string | null;
} {
  const nothing = { result: 'none' as const, expected: null };
  if (number.length !== 17) return nothing;
  let rest = 0;
  for (let place = 1; place <= 17; place++) {
    const value = worth(number.charAt(place - 1));
    if (value === null) return nothing;
    rest += value * weight(place);
    while (rest >= 11) rest -= 11;
  }
  const expected = rest === 10 ? 'X' : DIGITS.charAt(rest);
  if (number.charAt(8) === expected) return { result: 'right', expected };
  const first = number.charAt(0);
  const compulsory =
    '12345L'.includes(first) || (first === '7' && !'ABCDE'.includes(number.charAt(1)));
  return { result: compulsory ? 'wrong' : 'none', expected };
}

/** The spelling of an identifier; `null` when it is too long. Character by character. */
export function referenceSpelling(text: string): string | null {
  // Judged on the raw text, before any work.
  if (text.length > 1000) return null;
  const cased = text.normalize('NFKC').toLowerCase().toUpperCase().normalize('NFKC');
  const kept: string[] = [];
  for (const character of cased) {
    // The two Korean fillers, which show nothing, though they count as letters.
    const code = character.codePointAt(0);
    if (code === 0x115f || code === 0x1160) continue;
    if (/\p{L}/u.test(character) || /\p{Nd}/u.test(character)) kept.push(character);
  }
  const joined = kept.join('').normalize('NFKC');
  return Array.from(joined).length > 64 ? null : joined;
}
