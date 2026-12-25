// LinkedIn's `little` format, read and written by its page alone (docs/research/posting-linkedin.md,
// "post.text"): every reserved sign stands behind a backslash; a hashtag is `#word` or the template
// `{hashtag|\#|word}`, whose first sign the grammar also writes without the backslash and as the wide one, which
// is no reserved sign and never has a backslash.
// Written apart from `src/little.ts` on purpose: a mistake of the wire must not find its twin here.

/** A piece of words, or a hashtag with its sign and without the template. */
export type Piece = { words: string } | { tag: string; sign: string };

const RESERVED = '|{}@[]()<>#\\*_~';
const SIGNS = ['#', '＃'];
const OPEN = '{hashtag|';
const isReserved = (sign: string | undefined): boolean =>
  sign !== undefined && sign !== '' && RESERVED.includes(sign);

/** Words up to a reserved sign that no backslash protects. null: a backslash with nothing to protect. */
function wordsFrom(text: string, from: number): { words: string; to: number } | null {
  let words = '';
  let at = from;
  while (at < text.length) {
    const sign = text.charAt(at);
    if (sign === '\\') {
      const next = text.charAt(at + 1);
      if (!isReserved(next)) return null;
      words += next;
      at += 2;
    } else if (isReserved(sign)) break;
    else {
      words += sign;
      at += 1;
    }
  }
  return { words, to: at };
}

function templateFrom(text: string, from: number): { piece: Piece; to: number } | null {
  if (!text.startsWith(OPEN, from)) return null;
  let at = from + OPEN.length;
  if (text.startsWith('\\#', at)) at += 1;
  const sign = text.charAt(at);
  if (!SIGNS.includes(sign) || text.charAt(at + 1) !== '|') return null;
  const read = wordsFrom(text, at + 2);
  if (read === null || read.words === '' || text.charAt(read.to) !== '}') return null;
  return { piece: { tag: read.words, sign }, to: read.to + 1 };
}

/** The pieces of `text`, or null where the page's grammar has no reading of it. A mention has none here. */
export function readLittle(text: string): Piece[] | null {
  const pieces: Piece[] = [];
  let at = 0;
  while (at < text.length) {
    const sign = text.charAt(at);
    if (sign === '{') {
      const read = templateFrom(text, at);
      if (read === null) return null;
      pieces.push(read.piece);
      at = read.to;
    } else if (sign === '#') {
      const [word] = /^[\p{L}\p{N}]+/u.exec(text.slice(at + 1)) ?? [];
      if (word === undefined) return null;
      pieces.push({ tag: word, sign });
      at += 1 + word.length;
    } else {
      const read = wordsFrom(text, at);
      if (read === null || read.to === at) return null;
      pieces.push({ words: read.words });
      at = read.to;
    }
  }
  return pieces;
}

/** What a reader of the post sees. */
export const plainOf = (pieces: readonly Piece[]): string =>
  pieces.map((one) => ('words' in one ? one.words : `${one.sign}${one.tag}`)).join('');

const escaped = (text: string): string =>
  Array.from(text, (sign) => (isReserved(sign) ? `\\${sign}` : sign)).join('');

/** As LinkedIn gives it back: "hashtag data is returned with a template". */
export const writeLittle = (pieces: readonly Piece[]): string =>
  pieces
    .map((one) =>
      'words' in one ? escaped(one.words) : `${OPEN}${escaped(one.sign)}|${escaped(one.tag)}}`,
    )
    .join('');
