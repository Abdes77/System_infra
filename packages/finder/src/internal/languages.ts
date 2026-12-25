// The languages the finder writes in.
import type { FinderLanguage } from '../types.ts';

export const LANGUAGES = [
  'sv',
  'fi',
  'nb',
  'fr',
  'en',
] as const satisfies readonly FinderLanguage[];

const OF_COUNTRY: Record<string, readonly FinderLanguage[]> = {
  SE: ['sv'],
  FI: ['fi', 'sv'],
  NO: ['nb'],
  FR: ['fr'],
  IE: ['en'],
  GB: ['en'],
  US: ['en'],
  CA: ['en', 'fr'],
};

/** By ISO 3166 code in capitals; another country: none. */
export function languagesOf(country: string): readonly FinderLanguage[] {
  return (Object.hasOwn(OF_COUNTRY, country) && OF_COUNTRY[country]) || [];
}

/** By the first part of a BCP 47 tag; `no` and `nn` are answered in `nb`. */
export function toFinderLanguage(tag: string): FinderLanguage | null {
  const first = tag.split('-', 1)[0]?.toLowerCase();
  const code = first === 'no' || first === 'nn' ? 'nb' : first;
  return LANGUAGES.find((language) => language === code) ?? null;
}
