// The words there are (Q48.102): one entry per part that adds words, and the names of their forms.
import type { CapName, FormName } from '../types.ts';
import type { WordDefinition } from './define.ts';
import { unitWords } from './unit.ts';

/** The words of all parts by key, frozen. Throws a `TypeError` for a key twice. */
export function wordTable(
  parts: readonly (readonly WordDefinition[])[],
): Readonly<Record<string, WordDefinition>> {
  const table = new Map<string, WordDefinition>();
  for (const word of parts.flat()) {
    if (table.has(word.key)) throw new TypeError(`the word ${word.key} is defined twice`);
    table.set(word.key, word);
  }
  return Object.freeze(Object.fromEntries(table));
}

export const WORDS = wordTable([unitWords]);

export const WORD_KEYS: readonly string[] = Object.freeze(Object.keys(WORDS));

/** The ten names of a form: the five a pack gives, then each with a capital first letter. */
export const WORD_FORMS: readonly (FormName | CapName)[] = Object.freeze([
  'one',
  'many',
  'a',
  'the',
  'theMany',
  'oneCap',
  'manyCap',
  'aCap',
  'theCap',
  'theManyCap',
] as const);
