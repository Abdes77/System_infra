// Every word of our own lists, once, with a number from 1 on. A word of a text is looked up here a
// single time, when it is read; each list then asks by its number alone (`wordMap` of
// `sentences.ts`). Made once from our files; no word of a text is ever added.
import { comparable } from '@erp/knowledge';
import trades from './trades.json' with { type: 'json' };
import customers from './words/customers.json' with { type: 'json' };
import languages from './words/languages.json' with { type: 'json' };
import phrases from './words/phrases.json' with { type: 'json' };
import places from './words/places.json' with { type: 'json' };
import restricted from './words/restricted.json' with { type: 'json' };

/** By its number; 0 is a word of none of our lists. */
const words = [''];

// A word is found by a hash the reader makes on its way over the letters, so that a word we know
// is never cut out of the text. Four places or more for each word; what is taken goes to the next.
const PLACES = 1 << 14;
const numbers = new Uint16Array(PLACES);
const hashes = new Int32Array(PLACES);
/** The hash of a word and one letter more; that of no letter is 0. */
export const hashed = (hash: number, code: number): number => (Math.imul(hash, 31) + code) | 0;

function placeOf(hash: number): number {
  let place = (hash ^ (hash >>> 15)) & (PLACES - 1);
  while (numbers[place] !== 0 && hashes[place] !== hash) place = (place + 1) & (PLACES - 1);
  return place;
}
/** The number of the only word of ours with this hash, or 0; the caller compares the letters. */
export const numberBy = (hash: number): number => numbers[placeOf(hash)] as number;
/** Our own copy of the word with this number. */
export const wordNumbered = (number: number): string => words[number] as string;

function hashOf(word: string): number {
  let hash = 0;
  for (let at = 0; at < word.length; at += 1) hash = hashed(hash, word.charCodeAt(at));
  return hash;
}
/** The number of a word as `comparable` leaves it, or 0. */
export function numberOf(word: string): number {
  const number = numberBy(hashOf(word));
  return words[number] === word ? number : 0;
}

/** Whatever shape a file has, its texts are entries. */
function add(value: unknown): void {
  if (typeof value !== 'string') {
    for (const one of Object.values(value ?? {})) add(one);
    return;
  }
  for (const word of comparable(value).split(' ')) {
    const hash = hashOf(word);
    const place = placeOf(hash);
    // Two words with one hash: the second has no number, and a list keeps it by its text.
    if (word === '' || numbers[place] !== 0) continue;
    numbers[place] = words.length;
    hashes[place] = hash;
    words.push(word);
  }
}
add([trades, customers, languages, phrases, places, restricted]);

/** One more than the highest number. */
export const VOCABULARY = words.length;
