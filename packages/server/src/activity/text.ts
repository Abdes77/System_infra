// activityText(key, lang, values): the one way the text of a timeline entry is read. Texts live
// in locales/<lang>.json (only `en` today) as a flat map, namespace `activity`. A language without
// a catalog, or a key missing from it, falls back to English. The placeholder `{actor}` and any
// numeric member of an entry's data, by its name (`{count}`), are replaced by `values`; any other
// text stays as it is.
import en from './locales/en.json' with { type: 'json' };

type Catalog = Record<string, string>;

const catalogs: Record<string, Catalog> = { en };

/** The values a text may use: `actor` (a name) and numbers of the entry's data by their names. */
export type ActivityTextValues = Record<string, string | number | undefined>;

const lookup = (catalog: Catalog | undefined, key: string): string | undefined => {
  if (!catalog || !Object.hasOwn(catalog, key)) return undefined;
  const text = catalog[key];
  return typeof text === 'string' ? text : undefined;
};

/** True when the English catalog has `key`. */
export function hasActivityText(key: string): boolean {
  return lookup(en, key) !== undefined;
}

/** `text` with each `{name}` that `values` has replaced; any other text stays as it is. */
export function fillActivityText(text: string, values: ActivityTextValues = {}): string {
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return value === undefined ? whole : String(value);
  });
}

/** The text of `key` in `lang`, with `values` filled in; throws for a key English lacks. */
export function activityText(key: string, lang = 'en', values: ActivityTextValues = {}): string {
  const base = lang.toLowerCase().split('-')[0] ?? 'en';
  const text = lookup(catalogs[lang], key) ?? lookup(catalogs[base], key) ?? lookup(en, key);
  if (text === undefined) throw new Error(`activityText: no text for "${key}"`);
  return fillActivityText(text, values);
}
