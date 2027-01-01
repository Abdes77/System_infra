// printText(key, lang, vars): the texts printed on paper (design part 10, 2.18 and 4.2), in the
// pattern of `../emails/text.ts`: the server may not import `@erp/i18n`, so the paper texts live
// in locales/<lang>.json here (only `en` today) and the screen texts in the `print` namespace of
// `packages/i18n`. A key is `<namespace>:<dotted path>`, for example `print:pageNumber`. A language
// without a catalog, or a key missing from it, falls back to English; a key English lacks throws.
// `{name}` and `{{name}}` are replaced by `vars.name` when `vars` has it, and kept otherwise (the
// renderer fills `{page}` and `{pages}`, `@erp/print/format` fills `{{count}}`). With a number
// `vars.count` the text `<key>_<plural form>` (`_one`) is taken when the catalog has it, as the
// screen's catalog does it.
import en from './locales/en.json' with { type: 'json' };

type Catalog = { [key: string]: string | Catalog };

const catalogs: Record<string, Catalog> = { en };

function lookup(catalog: Catalog | undefined, key: string): string | undefined {
  const at = key.indexOf(':');
  if (at <= 0) return undefined;
  let node: string | Catalog | undefined = catalog;
  for (const part of [key.slice(0, at), ...key.slice(at + 1).split('.')]) {
    if (node === undefined || typeof node === 'string' || !Object.hasOwn(node, part)) {
      return undefined;
    }
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The paper text of `key` (`print:pageNumber`) in `lang`, with `vars` filled in. */
export function printText(
  key: string,
  lang = 'en',
  vars: Record<string, string | number> = {},
): string {
  const base = lang.toLowerCase().split('-')[0] ?? 'en';
  const { count } = vars;
  const textIn = (of: string): string | undefined => {
    if (!Object.hasOwn(catalogs, of)) return undefined;
    // The form of the language the text is in, which may not be the one asked for.
    const form = typeof count === 'number' ? new Intl.PluralRules(of).select(count) : 'other';
    return lookup(catalogs[of], `${key}_${form}`) ?? lookup(catalogs[of], key);
  };
  const text = textIn(lang) ?? textIn(base) ?? textIn('en');
  if (text === undefined) throw new Error(`printText: no text for "${key}"`);
  return text.replace(/\{\{(\w+)\}\}|\{(\w+)\}/g, (whole, double?: string, single?: string) => {
    const name = (double ?? single) as string;
    return Object.hasOwn(vars, name) ? String(vars[name]) : whole;
  });
}
