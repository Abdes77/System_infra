// The English name of a place the facts name, the one platforms look for, by a closed table of
// ours (Q41.1406, "Places in English" of autobuild/steps/TADA-brief-rules.md). Where the table
// cannot say for certain there is no name. It runs after the name was proven as it stands.
import { comparable } from '@erp/knowledge';
import names from './words/place-names.json' with { type: 'json' };

export interface Place {
  region: string | null;
  city: string | null;
  postalCode: string | null;
}

type Kind = 'regions' | 'cities';

/** Countries whose local name of a city is the English one. */
export const ENGLISH_SPEAKING: ReadonlySet<string> = new Set(['US', 'GB', 'IE', 'CA', 'AU', 'NZ']);
/** A city name that holds one of these is a Spanish name, not an English one. */
const SPANISH = [
  'nueva',
  'nuevo',
  'ciudad de',
  'condado de',
  'valle de',
  'del norte',
  'del sur',
  'occidental',
];

/** By country and kind: a written form and its English name; null: it stands for two names. */
const table = new Map<string, Map<string, string | null>>();
for (const [country, kinds] of Object.entries(names)) {
  for (const [kind, entries] of Object.entries<Record<string, string[]>>(kinds)) {
    const forms = new Map<string, string | null>();
    for (const [english, others] of Object.entries(entries)) {
      for (const form of [english, ...others].map(comparable)) {
        forms.set(form, forms.has(form) && forms.get(form) !== english ? null : english);
      }
    }
    table.set(`${country} ${kind}`, forms);
  }
}

/** The English name, or null where we do not know it. */
function english(country: string, kind: Kind, name: string): string | null {
  const written = comparable(name);
  const known = table.get(`${country} ${kind}`)?.get(written);
  if (known !== undefined) return known;
  if (kind === 'regions' || written === '' || !ENGLISH_SPEAKING.has(country)) return null;
  return SPANISH.some((mark) => ` ${written} `.includes(` ${mark} `)) ? null : name;
}

/**
 * The place with English names, or null: one of its names we do not know. What was null stays
 * null and the postal code is never touched, so a place never gets more exact or another one.
 */
export function englishPlace(place: Place & { country: string }): Place | null {
  const region = place.region === null ? null : english(place.country, 'regions', place.region);
  const city = place.city === null ? null : english(place.country, 'cities', place.city);
  if ((place.region !== null && region === null) || (place.city !== null && city === null)) {
    return null;
  }
  return { region, city, postalCode: place.postalCode };
}
