// connectorText(key): the texts a connector sends itself (today the Slack test message). They
// live in locales/en.json next to this file, the pattern of emails/text.ts. Labels of connectors,
// fields and operations are catalog keys of the `connectors` namespace that the client
// translates; the server never translates them.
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

/** The English text of `key` (dotted, for example `slack.testMessage`); a missing key throws. */
export function connectorText(key: string): string {
  const text = lookup(en, key);
  if (text === undefined) throw new Error(`connectorText: no text for "${key}"`);
  return text;
}
