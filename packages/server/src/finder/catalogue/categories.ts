// The categories of places of the shared catalogue (autobuild/SPEC.md Q39.204): one list of at
// most 400 keys with a parent and names in five languages, in categories.json. A plan searches by
// these keys, and a search for a key finds the keys beneath it. The mapping from the release's
// taxonomy to them is in tools/finder/categories.mjs. A place that is not mapped keeps
// the key `other`.
import data from './categories.json' with { type: 'json' };

export type CategoryLanguage = 'en' | 'sv' | 'fi' | 'nb' | 'fr';

export type CatalogueCategory = {
  readonly key: string;
  readonly parent: string | null;
  readonly names: Readonly<Record<CategoryLanguage, string>>;
};

export const CATALOGUE_CATEGORIES: readonly CatalogueCategory[] = Object.freeze(
  (data as CatalogueCategory[]).map((c) =>
    Object.freeze({ ...c, names: Object.freeze({ ...c.names }) }),
  ),
);

const byKey = new Map(CATALOGUE_CATEGORIES.map((c) => [c.key, c]));

const children = new Map<string, string[]>();
for (const { key, parent } of CATALOGUE_CATEGORIES) {
  if (parent === null) continue;
  const list = children.get(parent);
  if (list) list.push(key);
  else children.set(parent, [key]);
}

export function isCatalogueCategory(key: string): boolean {
  return byKey.has(key);
}

/** The keys and every key beneath them. A key that is not in the list is left out. */
export function withChildren(keys: readonly string[]): ReadonlySet<string> {
  const found = new Set<string>();
  const add = (key: string): void => {
    if (found.has(key)) return;
    found.add(key);
    for (const child of children.get(key) ?? []) add(child);
  };
  for (const key of keys) if (byKey.has(key)) add(key);
  return found;
}

const isLanguage = (language: string): language is CategoryLanguage =>
  language === 'en' ||
  language === 'sv' ||
  language === 'fi' ||
  language === 'nb' ||
  language === 'fr';

/** Every category with its name in `language`; a language the list does not have gives English. */
export function categoryNames(
  language: string,
): { key: string; name: string; parent: string | null }[] {
  const used: CategoryLanguage = isLanguage(language) ? language : 'en';
  return CATALOGUE_CATEGORIES.map(({ key, parent, names }) => ({ key, name: names[used], parent }));
}
