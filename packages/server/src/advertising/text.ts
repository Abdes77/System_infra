// advertisingText(key, vars?): the built-in text of advertising, today the terms a tenant accepts.
// The catalog is locales/en.json beside this file, the pattern of connectors/text.ts; a missing key
// throws.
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
 * The English text of `key` (dotted, for example `terms.price`) with each `{name}` replaced by
 * `vars.name`. A missing key throws, and so does a `{name}` without a value.
 */
export function advertisingText(
  key: string,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const text = lookup(en, key);
  if (text === undefined) throw new Error(`advertisingText: no text for "${key}"`);
  return text.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = vars !== undefined && Object.hasOwn(vars, name) ? vars[name] : undefined;
    if (value === undefined) throw new Error(`advertisingText: "${key}" needs the value "${name}"`);
    return String(value);
  });
}
