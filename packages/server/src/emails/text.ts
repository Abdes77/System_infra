// catalogText(catalogs, key, lang, values): the one lookup of built-in server text. Texts live in
// catalogs by language (`{ en: {...} }`); a language without a catalog, or a key missing from it,
// falls back to the base language and then to English. `{{name}}` is replaced by `values.name`;
// a placeholder without a value stays as written. emailText(key, lang, values, words) is that lookup
// on the email catalog (locales/<lang>.json, only `en` today) and throws for a key without text.
//
// `words` lays other texts over a catalog (Q43.605). A reader's language comes before the wording:
// laid over in `lang`, laid over in its base language, built in in `lang`, built in in the base
// language, laid over in English, built in in English. Without `words` the lookup is the plain one.
import en from './locales/en.json' with { type: 'json' };

/** A catalog: nested objects whose leaves are texts. */
export type TextCatalog = { [key: string]: string | TextCatalog };

/** Words laid over the catalog: key -> language -> text. */
export type Words = Readonly<Record<string, Readonly<Record<string, string>>>>;

const emailCatalogs: Record<string, TextCatalog> = { en };

/** The languages the email catalogs hold. */
export const EMAIL_LANGUAGES: readonly string[] = Object.keys(emailCatalogs);

function lookup(catalog: TextCatalog | undefined, key: string): string | undefined {
  let node: string | TextCatalog | undefined = catalog;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = Object.hasOwn(node, part) ? node[part] : undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

/** The text `words` lays over `key` in exactly `lang`; own properties only. */
function laidOver(words: Words | undefined, key: string, lang: string): string | undefined {
  if (!words || !Object.hasOwn(words, key)) return undefined;
  const texts: unknown = words[key];
  if (typeof texts !== 'object' || texts === null || !Object.hasOwn(texts, lang)) return undefined;
  const text = (texts as Record<string, unknown>)[lang];
  return typeof text === 'string' ? text : undefined;
}

/**
 * The text of `key` (dotted, for example `signInCode.subject`) in `lang` from `catalogs`, with
 * `words` laid over them (the order: top of this file) and `values` filled in; null when neither
 * holds it in `lang`, its base language or English.
 */
export function catalogText(
  catalogs: Readonly<Record<string, TextCatalog>>,
  key: string,
  lang = 'en',
  values: Readonly<Record<string, string | number>> = {},
  words?: Words,
): string | null {
  const base = lang.toLowerCase().split('-')[0] ?? 'en';
  const text =
    laidOver(words, key, lang) ??
    laidOver(words, key, base) ??
    lookup(catalogs[lang], key) ??
    lookup(catalogs[base], key) ??
    laidOver(words, key, 'en') ??
    lookup(catalogs.en, key);
  if (text === undefined) return null;
  return text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );
}

/**
 * The text of `key` (dotted, for example `signInCode.subject`) in `lang`, with `values` filled in;
 * a text of `words` for the key is used first (the order: top of this file).
 */
export function emailText(
  key: string,
  lang = 'en',
  values: Record<string, string | number> = {},
  words?: Words,
): string {
  const text = catalogText(emailCatalogs, key, lang, values, words);
  if (text === null) throw new Error(`emailText: no text for "${key}"`);
  return text;
}
