// emailText(key, lang, values): the one way an email template gets its text. Texts live in
// locales/<lang>.json (only `en` today); a language without a catalog, or a key missing from
// it, falls back to English. `{{name}}` is replaced by `values.name`.
import en from './locales/en.json' with { type: 'json' };

type Catalog = { [key: string]: string | Catalog };

const catalogs: Record<string, Catalog> = { en };

function lookup(catalog: Catalog | undefined, key: string): string | undefined {
  let node: string | Catalog | undefined = catalog;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The text of `key` (dotted, for example `signInCode.subject`) in `lang`, with `values` filled in. */
export function emailText(
  key: string,
  lang = 'en',
  values: Record<string, string | number> = {},
): string {
  const base = lang.toLowerCase().split('-')[0] ?? 'en';
  const text = lookup(catalogs[lang], key) ?? lookup(catalogs[base], key) ?? lookup(en, key);
  if (text === undefined) throw new Error(`emailText: no text for "${key}"`);
  return text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}
