// From the letters as they stand on the page, from left to right, to the text as it is written.

/** Letters of scripts written from right to left, with their marks; their digits are not. */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
export const isRightToLeft = (text: string): boolean => RIGHT_TO_LEFT.test(text);
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** Digits that a sign beside them can go with, and such signs: `15%`, `$12`. */
const PLAIN_DIGIT = /[0-9\u06f0-\u06f9]/;
const SIGN = /^[\p{Sc}#%\u2030\u00b0]$/u;
const ARABIC = /[\u0600-\u07bf\u0860-\u08ff]/;
/** Drawn the other way round in a text from right to left. */
const MIRRORED: Readonly<Record<string, string>> = Object.fromEntries(
  ['()', '[]', '{}', '<>', '«»', '‹›'].flatMap(([a, b]) => [
    [a, b],
    [b, a],
  ]),
);

/** Shapes a font has for a letter at its place in a word, and for letters drawn together: the
 * Latin ones and the Arabic ones. */
const SHAPES = /[\ufb00-\ufb06\ufb50-\ufdff\ufe70-\ufefc]/g;
/** Characters without a shape of their own; the two joiners belong to the spelling of a word. */
const SHAPELESS = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Numbers a font has for its own signs, such as two letters drawn together: which, nobody can know.
 * Those from U+F000 to U+F0FF are the characters of a font of signs and say more; they stay. */
const OWN_SIGNS = /[\ue000-\uefff\uf100-\uf8ff]/g;

/** The plain letters of one glyph's text. A soft hyphen that is drawn is a hyphen. */
export function plainLetters(text: string): string {
  const known = text.replaceAll('\u00ad', '-').replace(SHAPELESS, '').replace(OWN_SIGNS, '\ufffd');
  return known.replace(SHAPES, (shape) => {
    const plain = shape.normalize('NFKC');
    // A mark that stands alone comes with a space or a long line to stand on.
    return shape >= '\ufe70' && shape <= '\ufe7f' ? plain.replace(/[ \u0640]/g, '') : plain;
  });
}

type Side = 'right' | 'left' | 'digit' | null;

function sideOf(text: string): Side {
  if (LETTER.test(text)) return isRightToLeft(text) ? 'right' : 'left';
  return DIGIT.test(text) ? 'digit' : null;
}

/** The sides of parts that stand from left to right, signs that go with a number counted as digits.
 * After an Arabic letter a browser sets the sign of a number on its other side; after a letter of
 * another script, and at the beginning of the text, it leaves the sign where it is written. */
function sidesOf(parts: readonly string[]): Side[] {
  const sides = parts.map(sideOf);
  const strong = (from: number, step: 1 | -1) => {
    let i = from + step;
    while (sides[i] === 'digit' || sides[i] === null) i += step;
    return i;
  };
  const goes = parts.map((part, i) => {
    if (!SIGN.test(part)) return false;
    if (![parts[i - 1], parts[i + 1]].some((one) => PLAIN_DIGIT.test(one ?? ''))) return false;
    return sides[strong(i, -1)] === 'left' || !ARABIC.test(parts[strong(i, 1)] ?? '');
  });
  return sides.map((side, i) => (goes[i] ? 'digit' : side));
}

/** Whether the brackets in `before` each have their other half, there or before the next letter
 * from right to left. */
function closes(before: readonly string[], after: readonly string[], sides: readonly Side[]) {
  let open = 0;
  for (const part of before) {
    if (part === '(') open++;
    else if (part === ')' && --open < 0) return false;
  }
  for (let i = 0; i < after.length && open > 0 && sides[i] !== 'right'; i++) {
    if (after[i] === ')') open--;
  }
  return open === 0;
}

/** Of parts that stand from left to right, those from `from` to before `to` that keep this order in
 * a text from right to left: numbers, and words of the other direction with what is between them. */
function keptStretches(parts: readonly string[], sides: readonly Side[]): [number, number][] {
  const out: [number, number][] = [];
  const kept = (i: number) => sides[i] === 'left' || sides[i] === 'digit';
  for (let from = 0; from < parts.length; from++) {
    if (!kept(from)) continue;
    // `+46 8` with its sign in front was set from left to right as a whole.
    let whole = sides[from] === 'left' || (sides[from] === 'digit' && parts[from - 1] === '+');
    if (parts[from - 1] === '+') from--;
    let to = from + 1;
    for (;;) {
      let next = to;
      while (next < parts.length && sides[next] === null) next++;
      if (next >= parts.length || !kept(next)) break;
      const between = parts.slice(to, next).join('');
      // Only brackets that open and close inside of it belong to it.
      if (!closes(parts.slice(from, next), parts.slice(next), sides.slice(next))) break;
      if (!whole && sides[next] !== 'left' && !/^[.,:/\-−]?$/.test(between)) break;
      if (sides[next] === 'left') whole = true;
      to = next + 1;
    }
    out.push([from, to]);
    from = to - 1;
  }
  return out;
}

function turned(parts: readonly string[], sides: readonly Side[]): string[] {
  const out = parts.map((part) => MIRRORED[part] ?? part);
  for (const [from, to] of keptStretches(parts, sides)) {
    out.splice(from, to - from, ...parts.slice(from, to).reverse());
  }
  return out.reverse();
}

/**
 * The text of parts that stand from left to right on the page: each part is what one glyph shows,
 * its own letters in the order written. The direction is the one most of its letters have.
 */
export function written(parts: readonly string[]): { text: string; dir: 'ltr' | 'rtl' } {
  const sides = sidesOf(parts);
  const count = (side: Side) => sides.filter((one) => one === side).length;
  const right = count('right');
  if (right === 0) return { text: parts.join(''), dir: 'ltr' };
  if (right >= count('left')) return { text: turned(parts, sides).join(''), dir: 'rtl' };
  // Words from right to left inside a text of the other direction: each stretch turns alone.
  const out: string[] = [];
  for (let i = 0; i < parts.length; ) {
    if (sides[i] !== 'right') {
      out.push(parts[i++] as string);
      continue;
    }
    let to = i + 1;
    for (let next = to; next < parts.length && sides[next] !== 'left'; next++) {
      if (sides[next] === 'right') to = next + 1;
    }
    out.push(...turned(parts.slice(i, to), sides.slice(i, to)));
    i = to;
  }
  return { text: out.join(''), dir: 'ltr' };
}
