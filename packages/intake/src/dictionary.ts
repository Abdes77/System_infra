// The header dictionaries: which column headers mean which general concept, one file a language.
import en from '../dictionaries/en.json' with { type: 'json' };
import sv from '../dictionaries/sv.json' with { type: 'json' };
import type { Dictionary } from './types.ts';

/** A `Map`, so that a language named `constructor` is an unknown one. */
const LANGUAGES = new Map<string, Dictionary>([
  ['en', en],
  ['sv', sv],
]);

/**
 * What two spellings of one header have in common: lower case, accents folded, letters and digits
 * only. `E-mail`, `email` and `E_MAIL` are the same header.
 */
export function headerKey(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The headers of the named languages by concept, in the order given, each header of a concept once
 * (as the first language writes it). A regional tag means its language (`sv-SE` is `sv`); a
 * language without a file adds nothing. The result is frozen and has no prototype.
 */
export function loadDictionary(languages: readonly string[]): Dictionary {
  const merged = new Map<string, Map<string, string>>();
  for (const language of languages) {
    const file = LANGUAGES.get(language.toLowerCase().split(/[-_]/, 1)[0] ?? '');
    if (!file) continue;
    for (const [concept, headers] of Object.entries(file)) {
      const known = merged.get(concept) ?? new Map<string, string>();
      merged.set(concept, known);
      for (const header of headers) {
        const key = headerKey(header);
        if (!known.has(key)) known.set(key, header);
      }
    }
  }
  const out: Record<string, readonly string[]> = Object.create(null);
  for (const [concept, headers] of merged) out[concept] = Object.freeze([...headers.values()]);
  return Object.freeze(out);
}
