// The search in the units of a unit field, loaded with the field.
import type { UnitOption } from '../hooks.ts';

/**
 * The accents of Latin, Greek and Cyrillic letters and the vowel points of Hebrew and Arabic. The
 * vowel signs of other scripts are part of the name (as in the search of `people.list`).
 */
const ACCENT =
  /(?:[\u0300-\u036f]|[\u0591-\u05bd]|[\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]|[\u064b-\u065f]|\u0670)/g;

const fold = (value: string): string =>
  value.normalize('NFKD').replace(ACCENT, '').toLocaleLowerCase('und');

/**
 * The options whose path holds every word of `query`, without accents or case and in the order
 * given; so the name of a unit also finds the units below it. An empty query finds all.
 */
export function searchUnits(options: readonly UnitOption[], query: string): UnitOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    // The separator lets somebody type a path the way it is read.
    const path = fold(option.path.join(' / '));
    return words.every((word) => path.includes(word));
  });
}
