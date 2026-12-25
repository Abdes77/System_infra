// Texts made to break the `little` format and whoever reads it, out of a fixed seed.
import * as fc from 'fast-check';

/** From the grammar of the page: `Text` is an escaped reserved sign or any sign that is none. */
export const RESERVED = [...'|{}@[]()<>#\\*_~'];

export const PIECES = [
  ...RESERVED,
  '＃',
  '.',
  '/',
  '?',
  ':',
  '&',
  ' ',
  '\n',
  '\u00a0',
  'a',
  'é',
  '\u0301',
  'ع',
  '7',
  '\u{1F680}',
  '𝐀',
  '\ud800',
  'http://',
  'HtTpS://',
  'example.com',
  'hashtag',
  '{hashtag|\\#|',
  '@[',
  '](urn:li:person:1)',
  '{{secret:',
];
/** Up to `most` of the pieces in a row. */
export const texts = (pieces: readonly string[], most: number) =>
  fc.array(fc.constantFrom(...pieces), { maxLength: most }).map((all) => all.join(''));

/** `many` of them that can be sent: with words in them, and no half of a character, which no caller has. */
export async function sendable(many: number): Promise<string[]> {
  const all = await fc.sample(texts(PIECES, 30), { seed: 20261225, numRuns: 4 * many });
  return all.filter((text) => !/\p{Cs}/u.test(text) && text.trim() !== '').slice(0, many);
}
