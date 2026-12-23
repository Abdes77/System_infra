// notificationText(key, lang, values): the one way the texts of a notification are read. Texts
// live in locales/<lang>.json (only `en` today) as a flat map: the whole dotted key is one
// entry, so `system.test.title` and `system.test.title.noRecord` can both exist. A language
// without a catalog, or a key missing from it, falls back to English. The placeholders
// `{record}`, `{actor}`, `{count}` and `{day}` are replaced by `values`; any other text stays as it is.
import en from './locales/en.json' with { type: 'json' };

type Catalog = Record<string, string>;

const catalogs: Record<string, Catalog> = { en };

/** The placeholders a notification text may hold. */
export type NotificationTextValues = Partial<
  Record<'record' | 'actor' | 'count' | 'day', string | number>
>;

const lookup = (catalog: Catalog | undefined, key: string): string | undefined => {
  if (!catalog || !Object.hasOwn(catalog, key)) return undefined;
  const text = catalog[key];
  return typeof text === 'string' ? text : undefined;
};

/** True when the English catalog has `key`. */
export function hasNotificationText(key: string): boolean {
  return lookup(en, key) !== undefined;
}

/** The text of `key` in `lang`, with `values` filled in; throws for a key English lacks. */
export function notificationText(
  key: string,
  lang = 'en',
  values: NotificationTextValues = {},
): string {
  const base = lang.toLowerCase().split('-')[0] ?? 'en';
  const text = lookup(catalogs[lang], key) ?? lookup(catalogs[base], key) ?? lookup(en, key);
  if (text === undefined) throw new Error(`notificationText: no text for "${key}"`);
  return text.replace(
    /\{(record|actor|count|day)\}/g,
    (whole, name: keyof NotificationTextValues) => {
      const value = values[name];
      return value === undefined ? whole : String(value);
    },
  );
}
