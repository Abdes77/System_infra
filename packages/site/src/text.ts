// The built-in texts of a page, from the catalogs in `locales/`: flat files with the same keys and
// placeholders. The texts of the tenant are in the document and never here.
import ar from '../locales/ar.json' with { type: 'json' };
import en from '../locales/en.json' with { type: 'json' };
import sv from '../locales/sv.json' with { type: 'json' };

export type SiteTextKey = keyof typeof en;

const CATALOGS = new Map<string, Readonly<Record<SiteTextKey, string>>>([
  ['ar', ar],
  ['en', en],
  ['sv', sv],
]);

const firstPart = (language: string): string => language.split('-')[0] ?? '';

export const PLACEHOLDER = /\{([a-zA-Z]{1,40})\}/g;

/**
 * A built-in text: from the catalog of the exact language, else of its first part (`sv-SE` reads
 * `sv`), else in English. `lang` is `en` in that last case and must be marked where the text is
 * shown (`CatalogText` of the kit does it); otherwise it is null. `{name}` is filled in one pass, so what
 * a value holds is never read as a placeholder; one without a value stays as it is.
 */
export function siteText(
  key: SiteTextKey,
  language: string,
  values: Readonly<Record<string, string>> = {},
): { text: string; lang: 'en' | null } {
  const catalog = CATALOGS.get(language) ?? CATALOGS.get(firstPart(language));
  const text = (catalog ?? en)[key].replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? whole) : whole,
  );
  return { text, lang: catalog ? null : 'en' };
}

/**
 * What a language calls itself, for the choice of languages. Two of a site with the same first
 * part are told apart by the rest (`English (GB)`); a language the catalog lacks shows its code.
 */
export function languageName(language: string, all: readonly string[]): string {
  const base = firstPart(language);
  const key = `language.${base}`;
  if (!Object.hasOwn(en, key)) return language;
  const name = en[key as SiteTextKey];
  const rest = language.slice(base.length + 1);
  const shared = all.some((other) => other !== language && firstPart(other) === base);
  return shared && rest !== '' ? `${name} (${rest})` : name;
}
