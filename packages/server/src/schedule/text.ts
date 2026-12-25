// scheduleText(key, vars?): the built-in text of the schedule (the words of a booking's event in
// an outside calendar). The catalog is locales/en.json beside this file, the pattern of
// inbox/text.ts; a missing key throws.
import en from './locales/en.json' with { type: 'json' };

type Catalog = { [key: string]: string | Catalog };

function lookup(catalog: Catalog, key: string): string | undefined {
  let node: string | Catalog | undefined = catalog;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string' || !Object.hasOwn(node, part)) {
      return undefined;
    }
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * The English text of `key` (dotted, for example `event.title`) with each `{name}`
 * replaced by `vars.name`. A missing key throws, and so does a `{name}` without a value.
 */
export function scheduleText(
  key: string,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const text = lookup(en, key);
  if (text === undefined) throw new Error(`scheduleText: no text for "${key}"`);
  return text.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = vars !== undefined && Object.hasOwn(vars, name) ? vars[name] : undefined;
    if (value === undefined) throw new Error(`scheduleText: "${key}" needs the value "${name}"`);
    return String(value);
  });
}
