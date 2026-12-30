// fundsText(key, vars?): the texts this folder writes itself, today those of the invoice. The
// catalog is locales/en.json beside this file, the pattern of connectors/text.ts. Labels of
// screens are catalog keys the client translates; none is here.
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
 * The English text of `key` (dotted, for example `invoice.fee`) with each `{name}` replaced by
 * `vars.name`. A missing key throws, and so does a `{name}` without a value: a customer never
 * reads a placeholder on an invoice.
 */
export function fundsText(key: string, vars: Readonly<Record<string, string>> = {}): string {
  const text = lookup(en, key);
  if (text === undefined) throw new Error(`fundsText: no text for "${key}"`);
  return text.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = Object.hasOwn(vars, name) ? vars[name] : undefined;
    if (value === undefined) throw new Error(`fundsText: "${key}" needs the value "${name}"`);
    return value;
  });
}
